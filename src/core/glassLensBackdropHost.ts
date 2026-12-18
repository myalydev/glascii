// Inline-SVG backdrop refraction host for Safari/WebKit (macOS & iOS) and Firefox.
// Renders glascii's exact <filter> (Grey+Alpha displacement, 5-tap chromatic dispersion,
// specular rim light, inner shade, and Gaussian frost) natively over a live <img> backdrop
// clipped to the host's rounded corners — zero WebGL, zero mutation of user children.

import type { GlassParams } from '../params.js'
import type { GlassLensBakedImages } from './glassLensBake.js'
import type { GlassLensBaker } from './glassLensBakeQueue.js'
import type { GlassLensFilterInput } from './glassLensFilterHost.js'
import type { GlassLensCorners } from './glassLensGeometry.js'
import type { GlassLensMapUrls } from './glassLensMapCache.js'
import { HostBakes, type SvgMaps } from './hostBakes.js'
import type { GlassLensSlices } from './glassLensSlices.js'
import { patchDispersion, type GlassLensMotionTier } from './glassLensSvg.js'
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

export interface GlassLensBackdropOverlay {
  readonly href: string
  readonly bounds?: Element | null
}

function writeImageRect(el: SVGImageElement, rect: BackdropImageRect): void {
  el.setAttribute('x', String(roundSvg(rect.x)))
  el.setAttribute('y', String(roundSvg(rect.y)))
  el.setAttribute('width', String(roundSvg(rect.width)))
  el.setAttribute('height', String(roundSvg(rect.height)))
}

function resolveBackdropHref(img: HTMLImageElement): string {
  return img.currentSrc || img.src || img.getAttribute('src') || ''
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
  readonly backdrop?: HTMLImageElement | null
  readonly overlay?: GlassLensBackdropOverlay | null
  readonly scene?: GlassLensBackdropScene | null
  readonly tint?: string | null
}

interface HostState {
  readonly element: HTMLElement
  readonly layer: HTMLSpanElement
  readonly styles: InlineStyles
}

interface BakedState extends LiveBox {
  readonly key: string
  readonly maps: SvgMaps
  readonly ellipse: boolean
}

export class GlassLensBackdropHost {
  readonly id: string
  private readonly bakes: HostBakes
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
  private svgImageEl: SVGImageElement | null = null
  private svgOverlayEl: SVGImageElement | null = null
  private sceneGroupEl: SVGGElement | null = null
  private tintRectEl: SVGRectElement | null = null
  private filterEl: SVGFilterElement | null = null
  private lastHref = ''
  private lastRect: BackdropImageRect | null = null
  private lastOverlayHref = ''
  private lastOverlayRect: BackdropImageRect | null = null
  private active = true
  private disposed = false
  private readonly onBackdropLoad = () => {
    if (!this.disposed) this.syncBackdrop()
  }

  constructor(id: string, options: GlassLensBackdropOptions) {
    this.id = id
    this.bakes = new HostBakes('backdrop', id, options)
    this.backdrop = options.backdrop ?? null
    this.overlay = options.overlay?.href ? options.overlay : null
    this.scene = options.scene ?? null
    this.tint = options.tint ?? null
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
        'position:absolute;inset:0;z-index:-1;display:block;border-radius:inherit;overflow:hidden;pointer-events:none'
      element.prepend(layer)
      this.host = { element, layer, styles }
      this.backdrop?.addEventListener('load', this.onBackdropLoad, { passive: true })
      if (this.baked) this.renderSvg()
    } else if (tint !== undefined) {
      this.setTint(tint)
    }
  }

  setBackdrop(backdrop: HTMLImageElement | null): void {
    if (this.disposed || backdrop === this.backdrop) return
    if (this.host) this.backdrop?.removeEventListener('load', this.onBackdropLoad)
    this.backdrop = backdrop
    if (this.host) this.backdrop?.addEventListener('load', this.onBackdropLoad, { passive: true })
    if (this.host && this.baked) this.renderSvg()
  }

  setOverlay(overlay: GlassLensBackdropOverlay | null): void {
    if (this.disposed) return
    const next = overlay?.href ? overlay : null
    if (next?.href === this.overlay?.href && next?.bounds === this.overlay?.bounds) return
    const hrefChanged = (next?.href ?? '') !== this.lastOverlayHref
    this.overlay = next
    if (!this.host || !this.baked) return
    if (hrefChanged) this.renderSvg()
    else this.syncBackdrop()
  }

  setScene(scene: GlassLensBackdropScene | null): void {
    if (this.disposed || scene === this.scene) return
    // Commit the callback only after the candidate markup and its first sync succeed.
    if (this.baked && this.host) this.renderSvg(scene)
    this.scene = scene
  }

  setActive(active: boolean): void {
    if (this.active === active) return
    this.active = active
    if (active) this.syncBackdrop()
  }

  /** Interactive tiers reuse the original maps. Return to null for full quality. */
  setMotion(tier: GlassLensMotionTier | null): void {
    if (this.disposed || tier === this.motion) return
    this.motion = tier
    if (this.host && this.baked) this.renderSvg()
  }

  /** Saturate the filtered image and scene, leaving authored content and tint alone. */
  setSaturation(value: number): void {
    if (this.disposed || !Number.isFinite(value) || value < 0 || this.saturation === value) return
    this.saturation = value
    if (this.baked && this.host) this.renderSvg()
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
    const sameBlur = this.lastLens.frost === frost
    if (sameBlur && this.lastLens.dispersion === dispersion) return false
    const scalesOnly =
      !this.scene &&
      sameBlur &&
      this.filterEl &&
      (this.motion !== null ||
        patchDispersion(this.filterEl, this.baked.maps.maxOffset, dispersion))
    this.lastLens = { dispersion, frost }
    if (scalesOnly) this.syncBackdrop()
    else this.renderSvg()
    return true
  }

  /** Installed blobs remain leased while a live preview reprojects them. */
  getBakedImages(): GlassLensBakedImages | null {
    return this.bakes.getBakedImages()
  }

  async update(input: GlassLensFilterInput, preview?: GlassLensBakedImages): Promise<boolean> {
    if (this.disposed) return false
    const key = preview ? '' : opticalKey(input, input.lens)
    const { dispersion, frost } = input.lens
    const box = this.activeBox()
    if (!preview && this.baked?.key === key && box?.width === input.width && box.height === input.height) {
      // A → B → A must invalidate B even when the installed maps already match A.
      this.bakes.cancel()
      if (!this.setOptics(input.lens)) {
        if (this.scene) this.renderSvg()
        else this.syncBackdrop()
      }
      return true
    }

    return await this.bakes.svg(
      input,
      (maps) => {
        const previous = this.baked
        const previousLens = this.lastLens
        const previousBox = this.liveBox
        this.lastLens = { dispersion, frost }
        this.baked = {
          key,
          width: input.width,
          height: input.height,
          corners: { ...input.corners },
          ellipse: input.ellipse === true,
          maps,
        }
        this.liveBox = null
        try {
          this.renderSvg()
        } catch (error) {
          this.baked = previous
          this.lastLens = previousLens
          this.liveBox = previousBox
          throw error
        }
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
    }
  }

  /**
   * Resize the inline SVG lens in 1:1 user space without re-baking PNG maps.
   * When baked with `sliceMaps: true`, 9-slice corners stay exact physical pixels with zero
   * corner detachment or bevel distortion on Safari/WebKit and Firefox.
   */
  stretchTo(width: number, height: number, corners?: GlassLensCorners): boolean {
    if (this.disposed || !this.baked) return false
    const w = Math.max(1, width)
    const h = Math.max(1, height)
    const nextCorners = corners ? { ...corners } : this.baked.corners
    const current = this.activeBox()
    if (
      current &&
      Math.abs(current.width - w) < 0.05 &&
      Math.abs(current.height - h) < 0.05 &&
      cornersClose(current.corners, nextCorners)
    ) {
      return true
    }
    this.liveBox = { width: w, height: h, corners: nextCorners }
    if (this.host) this.renderSvg()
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
      }
    }

    return { bg, overlay: overlayRect }
  }

  private renderSvg(scene = this.scene): void {
    const host = this.host
    const baked = this.baked
    const box = this.activeBox()
    if (!host || !baked || !box) return
    const href = this.backdrop ? resolveBackdropHref(this.backdrop) : ''
    const overlayHref = this.overlay?.href ?? ''
    const fallbackRect: BackdropImageRect = { x: 0, y: 0, width: box.width, height: box.height }
    const measured = this.measureSceneRects()
    const bgRect = this.backdrop ? (measured.bg ?? fallbackRect) : null
    const overlayRect = overlayHref ? (measured.overlay ?? fallbackRect) : null
    const seq = ++this.filterSeq
    const filterId = `${this.id}-f-${seq}`
    const clipId = `${this.id}-c-${seq}`
    const { markup, layerClip } = buildBackdropMarkup({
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
      overlayRect,
      scene,
    })
    host.layer.style.clipPath = layerClip
    host.layer.style.setProperty('-webkit-clip-path', layerClip)
    // Atomic innerHTML swap guarantees WebKit parses <svg> fresh and invalidates its filter tree.
    const previous = scene ? host.layer.firstChild : null
    host.layer.innerHTML = markup

    // Scene code may need a connected group to measure. Roll back the actual
    // subtree before the pending image leases are released on a failed sync.
    const group = host.layer.querySelector<SVGGElement>('[data-glascii-scene]')
    if (scene && group) {
      try {
        scene.sync(group, box.width, box.height)
      } catch (error) {
        if (previous) host.layer.replaceChildren(previous)
        else host.layer.replaceChildren()
        throw error
      }
    }
    this.svgImageEl = host.layer.querySelector<SVGImageElement>('[data-glascii-img]')
    this.svgOverlayEl = host.layer.querySelector<SVGImageElement>('[data-glascii-overlay]')
    // Avoid reparsing and copying full image data URLs through the markup parser.
    this.svgImageEl?.setAttribute('href', href)
    this.svgOverlayEl?.setAttribute('href', overlayHref)
    this.sceneGroupEl = group
    this.tintRectEl = host.layer.querySelector<SVGRectElement>('[data-glascii-tint]')
    this.filterEl = host.layer.querySelector<SVGFilterElement>('filter')
    this.lastHref = href
    this.lastRect = bgRect
    this.lastOverlayHref = overlayHref
    this.lastOverlayRect = overlayRect
  }

  syncBackdrop(): void {
    const box = this.activeBox()
    if (!this.active || !this.host || !this.baked || !box) return
    const href = this.backdrop ? resolveBackdropHref(this.backdrop) : ''
    const overlayHref = this.overlay?.href ?? ''
    if (
      href !== this.lastHref ||
      overlayHref !== this.lastOverlayHref ||
      (this.backdrop !== null && !this.svgImageEl) ||
      (overlayHref !== '' && !this.svgOverlayEl) ||
      (this.scene !== null && !this.sceneGroupEl)
    ) {
      this.renderSvg()
      return
    }
    if (this.backdrop || overlayHref) {
      const measured = this.measureSceneRects()
      if (this.svgImageEl && measured.bg && !rectsClose(this.lastRect, measured.bg)) {
        this.lastRect = measured.bg
        writeImageRect(this.svgImageEl, measured.bg)
      }
      if (
        this.svgOverlayEl &&
        measured.overlay &&
        !rectsClose(this.lastOverlayRect, measured.overlay)
      ) {
        this.lastOverlayRect = measured.overlay
        writeImageRect(this.svgOverlayEl, measured.overlay)
      }
    }
    if (this.scene && this.sceneGroupEl) {
      this.scene.sync(this.sceneGroupEl, box.width, box.height)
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
    this.host = null
    this.backdrop?.removeEventListener('load', this.onBackdropLoad)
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
