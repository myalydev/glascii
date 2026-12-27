// Inline-SVG backdrop refraction host for Safari/WebKit (macOS & iOS) and Firefox.
// Renders glascii's exact <filter> (Grey+Alpha displacement, 5-tap chromatic dispersion,
// specular rim light, inner shade, and Gaussian frost) natively over a live <img> backdrop
// clipped to the host's rounded corners — zero WebGL, zero mutation of user children.

import type { GlassParams } from '../params.js'
import type { GlassLensBakedImages } from './glassLensBake.js'
import type { GlassLensBaker } from './glassLensBakeQueue.js'
import type { GlassLensFilterInput } from './glassLensFilterHost.js'
import type { GlassLensCorners } from './glassLensGeometry.js'
import { resolveSupportedGlassCornerShape, type GlassLensMapUrls } from './glassLensMapCache.js'
import { HostBakes, type SvgMaps } from './hostBakes.js'
import type { GlassLensSlices } from './glassLensSlices.js'
import { patchDispersion, type GlassLensMotionTier } from './glassLensSvg.js'
import { stretchInlineCard } from './glassLensLiveStretch.js'
import { opticalKey } from './mapKey.js'
import { InlineStyles, isTransparentCssColor } from './inlineStyles.js'
import {
  computeBackdropImageRect,
  computeOverlayImageRect,
  rectsClose,
  cornersClose,
  roundSvg,
  type BackdropImageRect,
} from './backdropGeometry.js'
import { createBackdropMotion, isWebKitBackdrop, MOTION_SETTLE_MS } from './backdropMotion.js'
import { buildBackdropMarkup, type LiveBox, type GlassLensBackdropScene } from './backdropMarkup.js'

export {
  buildGlassClipShapeMarkup,
  computeBackdropImageRect,
  computeOverlayImageRect,
  type BackdropImageRect,
  type BackdropRectInput,
} from './backdropGeometry.js'
export type { GlassLensBackdropScene } from './backdropMarkup.js'

const BACKDROP_ATTR = 'data-glascii-backdrop'
const DRAG_CURSOR = /^(grab|grabbing|move)$/

export interface GlassLensBackdropOverlay {
  readonly href: string
  readonly bounds?: Element | null
}

function writeImageRect(el: SVGImageElement | SVGFEImageElement, rect: BackdropImageRect): void {
  el.setAttribute('x', String(roundSvg(rect.x)))
  el.setAttribute('y', String(roundSvg(rect.y)))
  el.setAttribute('width', String(roundSvg(rect.width)))
  el.setAttribute('height', String(roundSvg(rect.height)))
}

function resolveBackdropHref(img: HTMLImageElement): string {
  return img.currentSrc || img.src || img.getAttribute('src') || ''
}

function resolveDrawableHref(img: HTMLImageElement | null): string {
  if (!img) return ''
  const href = resolveBackdropHref(img)
  if (!href) return ''
  if (typeof img.complete === 'boolean') {
    return img.complete && img.naturalWidth > 0 && img.naturalHeight > 0 ? href : ''
  }
  return href
}

function resolveNaturalSize(img: HTMLImageElement): { readonly w: number; readonly h: number } {
  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
    return { w: img.naturalWidth, h: img.naturalHeight }
  }
  const attrW = Number(img.getAttribute('width'))
  const attrH = Number(img.getAttribute('height'))
  return {
    w: Number.isFinite(attrW) && attrW > 0 ? attrW : 1920,
    h: Number.isFinite(attrH) && attrH > 0 ? attrH : 1080,
  }
}

export interface GlassLensBackdropOptions {
  readonly baker: GlassLensBaker
  readonly mapUrls: GlassLensMapUrls
  readonly sliceMaps?: boolean
  /** Return true only for images with opaque coverage over the entire lens. */
  readonly opaqueBackdrop?: (href: string) => boolean
  readonly preserveGradients?: boolean
  readonly backdrop?: HTMLImageElement | null
  readonly overlay?: GlassLensBackdropOverlay | null
  readonly scene?: GlassLensBackdropScene | null
  readonly tint?: string | null
}

interface HostState {
  readonly element: HTMLElement
  readonly layer: HTMLSpanElement
  readonly styles: InlineStyles
  readonly webkit: boolean
  readonly draggable: boolean
}

interface BakedState extends LiveBox {
  readonly key: string
  readonly maps: SvgMaps
  readonly ellipse: boolean
}

export class GlassLensBackdropHost {
  readonly id: string
  private readonly bakes: HostBakes
  private readonly opaqueBackdrop?: (href: string) => boolean
  private lastOpaque = false
  private backdrop: HTMLImageElement | null
  private overlay: GlassLensBackdropOverlay | null
  private scene: GlassLensBackdropScene | null
  private tint: string | null
  private host: HostState | null = null
  private baked: BakedState | null = null
  private liveBox: LiveBox | null = null
  private lastLens: Pick<GlassParams, 'dispersion' | 'frost'> = { dispersion: 0, frost: 0 }
  private filterSeq = 0
  private saturation = 1
  private motion: GlassLensMotionTier | null = null
  private preserveGradients: boolean
  private svgImageEl: SVGImageElement | SVGFEImageElement | null = null
  private svgOverlayEl: SVGImageElement | null = null
  private sceneGroupEl: SVGGElement | null = null
  private tintRectEl: SVGRectElement | null = null
  private filterEl: SVGFilterElement | null = null
  private lastHref = ''
  private lastRect: BackdropImageRect | null = null
  private lastOverlayHref = ''
  private lastOverlayRect: BackdropImageRect | null = null
  // Pointer capture can send a first move at the press position. The scene
  // still syncs on that frame and would otherwise repaint the whole SVG.
  private lastDrag = -Infinity
  private readonly onPointerMove = (event: PointerEvent) => {
    if (event.buttons) this.lastDrag = performance.now()
  }
  private projection?: ReturnType<typeof createBackdropMotion>
  private active = true
  private disposed = false
  private readonly onBackdropChange = () => {
    if (!this.disposed) this.syncBackdrop()
  }

  private listenBackdrop(backdrop: HTMLImageElement | null): void {
    if (!backdrop) return
    backdrop.addEventListener('load', this.onBackdropChange, { passive: true })
    backdrop.addEventListener('error', this.onBackdropChange, { passive: true })
  }

  private unlistenBackdrop(backdrop: HTMLImageElement | null): void {
    if (!backdrop) return
    backdrop.removeEventListener('load', this.onBackdropChange)
    backdrop.removeEventListener('error', this.onBackdropChange)
  }

  private commitRender(mutate?: () => void): void {
    const prevBackdrop = this.backdrop
    const prevOverlay = this.overlay
    const prevScene = this.scene
    const prevMotion = this.motion
    const prevSaturation = this.saturation
    const prevGradients = this.preserveGradients
    const prevTint = this.tint
    const prevLens = this.lastLens
    const prevBaked = this.baked
    const prevLiveBox = this.liveBox
    mutate?.()
    try {
      if (this.host && this.baked) this.renderSvg()
    } catch (error) {
      this.backdrop = prevBackdrop
      this.overlay = prevOverlay
      this.scene = prevScene
      this.motion = prevMotion
      this.saturation = prevSaturation
      this.preserveGradients = prevGradients
      this.tint = prevTint
      this.lastLens = prevLens
      this.baked = prevBaked
      this.liveBox = prevLiveBox
      throw error
    }
    if (this.backdrop !== prevBackdrop && this.host) {
      this.unlistenBackdrop(prevBackdrop)
      this.listenBackdrop(this.backdrop)
    }
  }

  constructor(id: string, options: GlassLensBackdropOptions) {
    this.id = id
    this.bakes = new HostBakes('backdrop', id, options)
    this.opaqueBackdrop = options.opaqueBackdrop
    this.preserveGradients = options.preserveGradients === true
    this.backdrop = options.backdrop ?? null
    this.overlay = options.overlay?.href ? options.overlay : null
    this.scene = options.scene ?? null
    this.tint = options.tint ?? null
  }

  isAttached(): boolean {
    return this.host !== null
  }

  attach(element: HTMLElement, tint?: string | null): void {
    if (this.disposed) return
    if (this.host && this.host.element !== element) this.detach()
    if (!this.host) {
      const view = element.ownerDocument.defaultView
      const computed = view?.getComputedStyle(element)
      if (tint !== undefined) {
        this.tint = isTransparentCssColor(tint) ? null : tint
      } else if (
        this.tint === null &&
        computed &&
        !isTransparentCssColor(computed.backgroundColor)
      ) {
        this.tint = computed.backgroundColor
      }
      const styles = new InlineStyles(element.style)
      if (computed?.position === 'static') styles.set('position', 'relative')
      if (!computed || computed.zIndex === 'auto') styles.set('z-index', '0')
      styles.setBackdrop('none')
      styles.set('background-color', 'transparent')

      const layer = element.ownerDocument.createElement('span')
      layer.setAttribute(BACKDROP_ATTR, 'true')
      layer.setAttribute('aria-hidden', 'true')
      layer.style.cssText =
        'position:absolute;inset:0;z-index:-1;display:block;border-radius:inherit;corner-shape:inherit;overflow:hidden;pointer-events:none'
      element.prepend(layer)
      const webkit = isWebKitBackdrop(element)
      if (webkit)
        element.addEventListener('pointermove', this.onPointerMove, {
          passive: true,
          capture: true,
        })
      const draggable = webkit && (element.draggable || DRAG_CURSOR.test(computed?.cursor ?? ''))
      this.host = { element, layer, styles, webkit, draggable }
      this.listenBackdrop(this.backdrop)
      if (this.baked) this.commitRender()
    } else if (tint !== undefined) {
      this.setTint(tint)
    }
  }

  configure(
    state: {
      readonly backdrop?: HTMLImageElement | null
      readonly overlay?: GlassLensBackdropOverlay | null
      readonly scene?: GlassLensBackdropScene | null
      readonly motion?: GlassLensMotionTier | null
      readonly saturation?: number
      readonly preserveGradients?: boolean
      readonly tint?: string | null
      readonly optics?: Pick<GlassParams, 'dispersion' | 'frost'>
      readonly stretch?: {
        readonly width: number
        readonly height: number
        readonly corners?: GlassLensCorners
      }
    },
    forceRender = false,
  ): void {
    if (this.disposed) return
    const nextBackdrop = state.backdrop !== undefined ? state.backdrop : this.backdrop
    const rawOverlay = state.overlay !== undefined ? state.overlay : this.overlay
    const nextOverlay = rawOverlay?.href ? rawOverlay : null
    const nextScene = state.scene !== undefined ? state.scene : this.scene
    const nextMotion = state.motion !== undefined ? state.motion : this.motion
    const nextSaturation =
      state.saturation !== undefined && Number.isFinite(state.saturation) && state.saturation >= 0
        ? state.saturation
        : this.saturation
    const nextGradients =
      state.preserveGradients !== undefined ? state.preserveGradients : this.preserveGradients
    const nextTint =
      state.tint !== undefined ? (isTransparentCssColor(state.tint) ? null : state.tint) : this.tint

    if (!this.host || !this.baked) {
      const prevBackdrop = this.backdrop
      this.backdrop = nextBackdrop
      this.overlay = nextOverlay
      this.scene = nextScene
      this.motion = nextMotion
      this.saturation = nextSaturation
      this.preserveGradients = nextGradients
      this.tint = nextTint
      if (this.host && nextBackdrop !== prevBackdrop) {
        this.unlistenBackdrop(prevBackdrop)
        this.listenBackdrop(nextBackdrop)
      }
      return
    }

    const backdropChanged = nextBackdrop !== this.backdrop
    const overlayHrefChanged = (nextOverlay?.href ?? '') !== this.lastOverlayHref
    const overlayBoundsChanged = !overlayHrefChanged && nextOverlay?.bounds !== this.overlay?.bounds
    const sceneChanged = nextScene !== this.scene
    const motionChanged = nextMotion !== this.motion
    const saturationChanged = nextSaturation !== this.saturation
    const gradientsChanged = nextGradients !== this.preserveGradients
    const tintChanged = nextTint !== this.tint

    let nextLiveBox = this.liveBox
    let stretchChanged = false
    if (state.stretch) {
      const w = Math.max(1, state.stretch.width)
      const h = Math.max(1, state.stretch.height)
      const nextCorners = state.stretch.corners ? { ...state.stretch.corners } : this.baked.corners
      const current = this.activeBox()
      if (
        !current ||
        Math.abs(current.width - w) >= 0.05 ||
        Math.abs(current.height - h) >= 0.05 ||
        !cornersClose(current.corners, nextCorners)
      ) {
        stretchChanged = true
        nextLiveBox = {
          width: w,
          height: h,
          corners: nextCorners,
          cornerShape: this.baked.cornerShape,
        }
      }
    }

    const nextLens = state.optics
      ? { dispersion: state.optics.dispersion, frost: state.optics.frost }
      : this.lastLens
    const sameBlur = this.lastLens.frost === nextLens.frost
    const opticsChanged = !sameBlur || this.lastLens.dispersion !== nextLens.dispersion

    const rebuild =
      (forceRender && nextScene !== null) ||
      backdropChanged ||
      overlayHrefChanged ||
      sceneChanged ||
      motionChanged ||
      saturationChanged ||
      gradientsChanged ||
      (this.lastHref !== '' && this.lastOpaque !== (this.opaqueBackdrop?.(this.lastHref) === true))
    if (
      !rebuild &&
      stretchChanged &&
      nextLiveBox &&
      !opticsChanged &&
      !tintChanged &&
      !overlayBoundsChanged &&
      this.tryStretch(nextLiveBox)
    )
      return
    const structuralChange = rebuild || stretchChanged
    const patchedOptics =
      !structuralChange &&
      opticsChanged &&
      !nextScene &&
      sameBlur &&
      this.filterEl !== null &&
      (nextMotion !== null ||
        patchDispersion(this.filterEl, this.baked.maps.maxOffset, nextLens.dispersion))

    if (structuralChange || (opticsChanged && !patchedOptics)) {
      this.commitRender(() => {
        this.backdrop = nextBackdrop
        this.overlay = nextOverlay
        this.scene = nextScene
        this.motion = nextMotion
        this.saturation = nextSaturation
        this.preserveGradients = nextGradients
        this.tint = nextTint
        if (stretchChanged) this.liveBox = nextLiveBox
        if (opticsChanged) this.lastLens = nextLens
      })
      return
    }

    if (patchedOptics) {
      this.resetProjection()
      this.lastLens = nextLens
    }
    if (overlayBoundsChanged || patchedOptics || forceRender) {
      const prevOverlay = this.overlay
      this.overlay = nextOverlay
      try {
        this.syncBackdrop()
      } catch (error) {
        this.overlay = prevOverlay
        throw error
      }
    }
    if (tintChanged) {
      this.setTint(nextTint)
    }
  }

  setBackdrop(backdrop: HTMLImageElement | null): void {
    this.configure({ backdrop })
  }

  setOverlay(overlay: GlassLensBackdropOverlay | null): void {
    this.configure({ overlay })
  }

  setScene(scene: GlassLensBackdropScene | null): void {
    this.configure({ scene })
  }

  setActive(active: boolean): void {
    if (this.active === active) return
    this.active = active
    if (!active) this.resetProjection()
    if (active) this.syncBackdrop()
  }

  /** Interactive tiers reuse the original maps. Return to null for full quality. */
  setMotion(tier: GlassLensMotionTier | null): void {
    this.configure({ motion: tier })
  }

  /** Saturate the filtered image and scene, leaving authored content and tint alone. */
  setSaturation(value: number): void {
    if (!Number.isFinite(value) || value < 0) return
    this.configure({ saturation: value })
  }

  setPreserveGradients(value: boolean): void {
    this.configure({ preserveGradients: value })
  }

  setTint(tint: string | null): void {
    const normalized = isTransparentCssColor(tint) ? null : tint
    if (normalized === this.tint) return
    this.tint = normalized
    if (this.tintRectEl) {
      this.tintRectEl.setAttribute('fill', this.tint ?? 'none')
    }
  }

  /** Apply live values synchronously so a rapid change back to the original value is never skipped. */
  setOptics({ dispersion, frost }: Pick<GlassParams, 'dispersion' | 'frost'>): boolean {
    if (this.disposed || !this.baked) return false
    if (this.lastLens.frost === frost && this.lastLens.dispersion === dispersion) return false
    this.configure({ optics: { dispersion, frost } })
    return true
  }

  /** Installed blobs remain leased while a live preview reprojects them. */
  getBakedImages(): GlassLensBakedImages | null {
    return this.bakes.getBakedImages()
  }

  async update(
    input: GlassLensFilterInput,
    getState?: () => {
      readonly backdrop?: HTMLImageElement | null
      readonly overlay?: GlassLensBackdropOverlay | null
      readonly scene?: GlassLensBackdropScene | null
      readonly motion?: GlassLensMotionTier | null
      readonly saturation?: number
      readonly preserveGradients?: boolean
      readonly tint?: string | null
      readonly optics?: Pick<GlassParams, 'dispersion' | 'frost'>
    },
    preview?: GlassLensBakedImages,
  ): Promise<boolean> {
    if (this.disposed) return false
    const key = preview ? '' : opticalKey(input, input.lens)
    const { dispersion, frost } = input.lens
    const box = this.activeBox()
    if (
      !preview &&
      this.baked?.key === key &&
      box?.width === input.width &&
      box.height === input.height
    ) {
      // A → B → A must invalidate B even when the installed maps already match A.
      this.bakes.cancel()
      const extra = getState?.()
      if (extra) {
        this.configure(
          {
            ...extra,
            optics: extra.optics ?? { dispersion, frost },
          },
          true,
        )
      } else if (!this.setOptics(input.lens)) {
        if (this.scene) this.commitRender()
        else this.syncBackdrop()
      }
      return true
    }

    const cornerShape = resolveSupportedGlassCornerShape(input.cornerShape)
    return await this.bakes.svg(
      input,
      (maps) => {
        const extra = getState?.()
        const lens = extra?.optics ?? { dispersion, frost }
        this.commitRender(() => {
          if (extra) {
            if (extra.backdrop !== undefined) this.backdrop = extra.backdrop
            if (extra.overlay !== undefined) {
              this.overlay = extra.overlay?.href ? extra.overlay : null
            }
            if (extra.scene !== undefined) this.scene = extra.scene
            if (extra.motion !== undefined) this.motion = extra.motion
            if (
              extra.saturation !== undefined &&
              Number.isFinite(extra.saturation) &&
              extra.saturation >= 0
            ) {
              this.saturation = extra.saturation
            }
            if (extra.preserveGradients !== undefined) {
              this.preserveGradients = extra.preserveGradients
            }
            if (extra.tint !== undefined) {
              this.tint = isTransparentCssColor(extra.tint) ? null : extra.tint
            }
          }
          this.lastLens = { dispersion: lens.dispersion, frost: lens.frost }
          this.baked = {
            key,
            width: input.width,
            height: input.height,
            corners: { ...input.corners },
            cornerShape,
            ellipse: input.ellipse === true,
            maps,
          }
          this.liveBox = null
        })
      },
      preview,
    )
  }

  private activeBox(): LiveBox | null {
    if (this.liveBox) return this.liveBox
    if (!this.baked) return null
    return {
      width: this.baked.width,
      height: this.baked.height,
      corners: this.baked.corners,
      cornerShape: this.baked.cornerShape,
    }
  }

  /**
   * Resize the inline SVG lens in 1:1 user space without re-baking PNG maps.
   * When baked with `sliceMaps: true`, 9-slice corners stay exact physical pixels with zero
   * corner detachment or bevel distortion on Safari/WebKit and Firefox.
   */
  stretchTo(width: number, height: number, corners?: GlassLensCorners): boolean {
    if (this.disposed || !this.baked) return false
    this.configure({
      stretch: {
        width,
        height,
        ...(corners ? { corners } : {}),
      },
    })
    return true
  }

  // Reuse a fixed-radius clip only when the scene can update its own geometry.
  private tryStretch(next: LiveBox): boolean {
    const current = this.activeBox()
    const maps = this.baked?.maps
    const filter = this.filterEl
    if (
      !current ||
      !filter ||
      !maps?.strips ||
      !maps.slices ||
      this.motion === 'frost' ||
      (this.scene && !this.scene.resizeInPlace) ||
      !cornersClose(current.corners, next.corners) ||
      Math.min(next.width, next.height, current.width, current.height) < 2 * next.corners.topLeft ||
      !stretchInlineCard(filter, maps.slices, next.width, next.height)
    )
      return false
    const previous = this.liveBox
    this.liveBox = next
    try {
      this.syncBackdrop()
    } catch (error) {
      this.liveBox = previous
      stretchInlineCard(filter, maps.slices, current.width, current.height)
      throw error
    }
    return true
  }

  getSlices(): GlassLensSlices | null {
    return this.baked?.maps.slices ?? null
  }

  getBakedBox(): { readonly width: number; readonly height: number } | null {
    return this.baked ? { width: this.baked.width, height: this.baked.height } : null
  }

  private measureSceneRects(): {
    readonly bg: BackdropImageRect | null
    readonly overlay: BackdropImageRect | null
  } {
    const host = this.host
    const box = this.activeBox()
    const backdrop = this.backdrop
    const overlay = this.overlay
    if (!host || !box || (!backdrop && !overlay)) return { bg: null, overlay: null }

    const lensRect = host.element.getBoundingClientRect()
    if (lensRect.width <= 0 || lensRect.height <= 0) return { bg: null, overlay: null }

    let bg: BackdropImageRect | null = null
    let plateRect: DOMRect | null = null
    if (backdrop) {
      plateRect = backdrop.getBoundingClientRect()
      if (plateRect.width > 0 && plateRect.height > 0) {
        const view = host.element.ownerDocument.defaultView
        const style = view?.getComputedStyle(backdrop)
        const nat = resolveNaturalSize(backdrop)
        bg = computeBackdropImageRect({
          plateLeft: plateRect.left,
          plateTop: plateRect.top,
          plateWidth: plateRect.width,
          plateHeight: plateRect.height,
          naturalWidth: nat.w,
          naturalHeight: nat.h,
          objectFit: style?.objectFit || 'cover',
          objectPosition: style?.objectPosition || '50% 50%',
          lensLeft: lensRect.left,
          lensTop: lensRect.top,
          lensWidth: lensRect.width,
          lensHeight: lensRect.height,
          viewWidth: box.width,
          viewHeight: box.height,
        })
      }
    }

    let overlayRect: BackdropImageRect | null = null
    if (overlay?.href) {
      const boundsEl = overlay.bounds ?? backdrop
      if (boundsEl) {
        const boundsRect =
          boundsEl === backdrop && plateRect ? plateRect : boundsEl.getBoundingClientRect()
        if (boundsRect.width > 0 && boundsRect.height > 0) {
          overlayRect = computeOverlayImageRect(boundsRect, lensRect, box.width, box.height)
        }
      } else {
        overlayRect = { x: 0, y: 0, width: box.width, height: box.height }
      }
    }

    return { bg, overlay: overlayRect }
  }

  private getProjection() {
    if (
      !this.active ||
      !this.host?.webkit ||
      !this.baked ||
      !this.backdrop ||
      !this.preserveGradients ||
      this.motion ||
      this.liveBox ||
      this.lastLens.frost !== 0
    )
      return null
    if (this.projection !== undefined) return this.projection
    this.projection = createBackdropMotion({
      layer: this.host.layer,
      plate: this.backdrop,
      overlay: this.svgOverlayEl,
      scene: this.sceneGroupEl,
      maps: this.baked.maps,
      width: this.baked.width,
      height: this.baked.height,
      dispersion: this.lastLens.dispersion,
      saturation: this.saturation,
    })
    return this.projection
  }

  private resetProjection() {
    this.projection?.stop()
    this.projection = undefined
  }

  private renderSvg(): void {
    this.resetProjection()
    const host = this.host
    const baked = this.baked
    const box = this.activeBox()
    const scene = this.scene
    if (!host || !baked || !box) return
    const href = resolveDrawableHref(this.backdrop)
    const overlayHref = this.overlay?.href ?? ''
    const fallbackRect: BackdropImageRect = { x: 0, y: 0, width: box.width, height: box.height }
    const measured = href || overlayHref ? this.measureSceneRects() : { bg: null, overlay: null }
    const bgRect = href ? (measured.bg ?? fallbackRect) : null
    const overlayRect = overlayHref ? (measured.overlay ?? fallbackRect) : null
    const seq = ++this.filterSeq
    const filterId = `${this.id}-f-${seq}`
    const clipId = `${this.id}-c-${seq}`
    const opaqueBackdrop = !!href && this.opaqueBackdrop?.(href) === true
    const { markup, layerClip } = buildBackdropMarkup({
      opaqueBackdrop,
      filterId,
      clipId,
      box,
      ellipse: baked.ellipse,
      maps: baked.maps,
      lens: this.lastLens,
      saturation: this.saturation,
      motion: this.motion,
      tint: this.tint,
      bgRect,
      preserveGradients: this.preserveGradients,
      overlayRect,
      scene,
    })
    const prevClip = host.layer.style.clipPath
    const prevWebkitClip = host.layer.style.getPropertyValue('-webkit-clip-path')
    const prevCornerShape = host.layer.style.getPropertyValue('corner-shape')
    const previous = host.layer.firstChild
    const layerCornerShape = baked.ellipse ? 'round' : (box.cornerShape ?? 'round')
    host.layer.style.clipPath = layerClip
    host.layer.style.setProperty('-webkit-clip-path', layerClip)
    host.layer.style.setProperty('corner-shape', layerCornerShape)
    // Atomic innerHTML swap guarantees WebKit parses <svg> fresh and invalidates its filter tree.
    host.layer.innerHTML = markup

    // Scene code may need a connected group to measure. Roll back the actual
    // subtree and outer clip before pending image leases are released on a failed sync.
    const group = host.layer.querySelector<SVGGElement>('[data-glascii-scene]')
    if (scene && group) {
      try {
        scene.sync(group, box.width, box.height)
      } catch (error) {
        host.layer.style.clipPath = prevClip
        if (prevWebkitClip) host.layer.style.setProperty('-webkit-clip-path', prevWebkitClip)
        else host.layer.style.removeProperty('-webkit-clip-path')
        if (prevCornerShape) host.layer.style.setProperty('corner-shape', prevCornerShape)
        else host.layer.style.removeProperty('corner-shape')
        if (previous) host.layer.replaceChildren(previous)
        else host.layer.replaceChildren()
        throw error
      }
    }
    this.svgImageEl = host.layer.querySelector<SVGImageElement | SVGFEImageElement>(
      '[data-glascii-img]',
    )
    this.svgOverlayEl = host.layer.querySelector<SVGImageElement>('[data-glascii-overlay]')
    // Avoid reparsing and copying full image data URLs through the markup parser.
    if (href) this.svgImageEl?.setAttribute('href', href)
    if (overlayHref) this.svgOverlayEl?.setAttribute('href', overlayHref)
    this.sceneGroupEl = group
    this.tintRectEl = host.layer.querySelector<SVGRectElement>('[data-glascii-tint]')
    this.filterEl = host.layer.querySelector<SVGFilterElement>('filter')
    this.lastOpaque = opaqueBackdrop
    this.lastHref = href
    this.lastRect = bgRect
    this.lastOverlayHref = overlayHref
    this.lastOverlayRect = overlayRect
    if (host.draggable && bgRect) this.getProjection()?.prepare(bgRect, overlayRect)
  }

  syncBackdrop(): void {
    const box = this.activeBox()
    if (!this.active || !this.host || !this.baked || !box) return
    const href = resolveDrawableHref(this.backdrop)
    const overlayHref = this.overlay?.href ?? ''
    if (
      href !== this.lastHref ||
      overlayHref !== this.lastOverlayHref ||
      (href !== '' && !this.svgImageEl) ||
      (href === '' && this.svgImageEl !== null) ||
      (overlayHref !== '' && !this.svgOverlayEl) ||
      (this.scene !== null && !this.sceneGroupEl)
    ) {
      this.commitRender()
      return
    }
    let prevRect: BackdropImageRect | null = null
    let wroteBg = false
    let prevOverlayRect: BackdropImageRect | null = null
    let wroteOverlay = false
    if (href || overlayHref) {
      const measured = this.measureSceneRects()
      if (this.svgImageEl && measured.bg && !rectsClose(this.lastRect, measured.bg)) {
        prevRect = this.lastRect
        wroteBg = true
        this.lastRect = measured.bg
        writeImageRect(this.svgImageEl, measured.bg)
      }
      if (
        this.svgOverlayEl &&
        measured.overlay &&
        !rectsClose(this.lastOverlayRect, measured.overlay)
      ) {
        prevOverlayRect = this.lastOverlayRect
        wroteOverlay = true
        this.lastOverlayRect = measured.overlay
        writeImageRect(this.svgOverlayEl, measured.overlay)
      }
    }
    if (this.scene && this.sceneGroupEl) {
      try {
        this.scene.sync(this.sceneGroupEl, box.width, box.height)
      } catch (error) {
        if (wroteBg) {
          this.lastRect = prevRect
          if (prevRect && this.svgImageEl) writeImageRect(this.svgImageEl, prevRect)
        }
        if (wroteOverlay) {
          this.lastOverlayRect = prevOverlayRect
          if (prevOverlayRect && this.svgOverlayEl) {
            writeImageRect(this.svgOverlayEl, prevOverlayRect)
          }
        }
        throw error
      }
    }
    if (!this.lastRect) return
    const moved = wroteBg || wroteOverlay || performance.now() - this.lastDrag < MOTION_SETTLE_MS
    if (moved || this.scene) {
      const projection = moved ? this.getProjection() : this.projection
      projection?.draw(this.lastRect, this.lastOverlayRect, moved)
    }
  }

  getActiveElement(): SVGFilterElement | null {
    return this.filterEl
  }

  cancelPendingUpdate(): void {
    this.bakes.cancel()
  }

  detach(): void {
    const host = this.host
    if (!host) return
    this.resetProjection()
    if (host.webkit) host.element.removeEventListener('pointermove', this.onPointerMove, true)
    this.lastDrag = -Infinity
    this.host = null
    this.unlistenBackdrop(this.backdrop)
    host.layer.remove()
    this.svgImageEl = null
    this.svgOverlayEl = null
    this.sceneGroupEl = null
    this.tintRectEl = null
    this.filterEl = null
    this.lastHref = ''
    this.lastRect = null
    this.lastOverlayHref = ''
    this.lastOverlayRect = null
    host.styles.restoreAll()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.detach()
    this.baked = null
    this.liveBox = null
    this.bakes.dispose()
  }
}
