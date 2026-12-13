// Inline-SVG backdrop refraction host for Safari/WebKit (macOS & iOS) and Firefox.
// Renders glascii's exact <filter> (Grey+Alpha displacement, 5-tap chromatic dispersion,
// specular rim light, inner shade, and Gaussian frost) natively over a live <img> backdrop
// clipped to the host's rounded corners — zero WebGL, zero mutation of user children.

import { GLASS_FROST_SIGMA_PER_UNIT, type GlassParams } from '../params.js'
import type { GlassLensBaker } from './glassLensBakeQueue.js'
import type { GlassLensFilterInput } from './glassLensFilterHost.js'
import type { GlassLensCorners } from './glassLensGeometry.js'
import {
  LensMapSet,
  resolveSupportedGlassCornerShape,
  type GlassLensMapUrls,
} from './glassLensMapCache.js'
import type { GlassLensSlices } from './glassLensSlices.js'
import { glassLensFilterVariantMarkup, patchDispersion, type GlassLensMotionTier } from './glassLensSvg.js'

import { opticalKey } from './mapKey.js'
import { resolveCssCornerRadii } from './cornerRadii.js'

const BACKDROP_ATTR = 'data-glascii-backdrop'
const POSITION_TOKEN = /calc\([^)]*\)|[^\s]+/g
const POSITION_TERMS = /^calc\(\s*(-?[\d.]+)(%|px)\s*([+-])\s*([\d.]+)(%|px)\s*\)$/

const n = (value: number) => Number(value.toFixed(3))

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function isTransparentColor(value: string | null | undefined): boolean {
  if (!value) return true
  const trimmed = value.trim()
  return (
    trimmed === '' ||
    trimmed === 'none' ||
    trimmed === 'transparent' ||
    trimmed === 'rgba(0, 0, 0, 0)' ||
    trimmed === 'rgb(0 0 0 / 0)'
  )
}

function parsePositionAxis(token: string | undefined, containerDim: number, contentDim: number): number {
  const gap = containerDim - contentDim
  if (!token || token === 'center') return gap * 0.5
  if (token === 'left' || token === 'top') return 0
  if (token === 'right' || token === 'bottom') return gap
  // Computed edge offsets such as right 15px serialize as calc(100% - 15px).
  const calc = token.startsWith('calc(') && POSITION_TERMS.exec(token)
  if (calc) {
    const unit = (value: string | undefined, suffix: string | undefined) =>
      Number(value) * (suffix === '%' ? gap / 100 : 1)
    return unit(calc[1], calc[2]) + (calc[3] === '-' ? -1 : 1) * unit(calc[4], calc[5])
  }
  if (token.endsWith('%')) {
    const pct = Number.parseFloat(token)
    return Number.isFinite(pct) ? gap * (pct / 100) : gap * 0.5
  }
  const px = Number.parseFloat(token)
  return Number.isFinite(px) ? px : gap * 0.5
}

export interface BackdropRectInput {
  readonly plateLeft: number
  readonly plateTop: number
  readonly plateWidth: number
  readonly plateHeight: number
  readonly naturalWidth: number
  readonly naturalHeight: number
  readonly objectFit: string
  readonly objectPosition: string
  readonly lensLeft: number
  readonly lensTop: number
  readonly lensWidth: number
  readonly lensHeight: number
  readonly viewWidth: number
  readonly viewHeight: number
}

export interface BackdropImageRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface GlassLensBackdropOverlay {
  readonly href: string
  readonly bounds?: Element | null
}

export interface GlassLensBackdropScene {
  readonly renderMarkup: (width: number, height: number, margin: number) => string
  readonly sync: (group: SVGGElement, width: number, height: number) => void
}

export function computeOverlayImageRect(
  boundsRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  lensRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  viewWidth: number,
  viewHeight: number,
): BackdropImageRect {
  const sx = viewWidth > 0 && lensRect.width > 0 ? lensRect.width / viewWidth : 1
  const sy = viewHeight > 0 && lensRect.height > 0 ? lensRect.height / viewHeight : 1
  return {
    x: (boundsRect.left - lensRect.left) / sx,
    y: (boundsRect.top - lensRect.top) / sy,
    width: boundsRect.width / sx,
    height: boundsRect.height / sy,
  }
}

function rectsClose(a: BackdropImageRect | null, b: BackdropImageRect): boolean {
  return (
    a !== null &&
    Math.abs(a.x - b.x) < 0.05 &&
    Math.abs(a.y - b.y) < 0.05 &&
    Math.abs(a.width - b.width) < 0.05 &&
    Math.abs(a.height - b.height) < 0.05
  )
}

function writeImageRect(el: SVGImageElement, rect: BackdropImageRect): void {
  el.setAttribute('x', String(n(rect.x)))
  el.setAttribute('y', String(n(rect.y)))
  el.setAttribute('width', String(n(rect.width)))
  el.setAttribute('height', String(n(rect.height)))
}

export function computeBackdropImageRect(input: BackdropRectInput): BackdropImageRect {
  const plateW = Math.max(1, input.plateWidth)
  const plateH = Math.max(1, input.plateHeight)
  const natW = input.naturalWidth > 0 ? input.naturalWidth : plateW
  const natH = input.naturalHeight > 0 ? input.naturalHeight : plateH

  let drawW = plateW
  let drawH = plateH
  switch (input.objectFit) {
    case 'fill':
      break
    case 'contain': {
      const s = Math.min(plateW / natW, plateH / natH)
      drawW = natW * s
      drawH = natH * s
      break
    }
    case 'none':
      drawW = natW
      drawH = natH
      break
    case 'scale-down': {
      const s = Math.min(1, plateW / natW, plateH / natH)
      drawW = natW * s
      drawH = natH * s
      break
    }
    default: {
      const s = Math.max(plateW / natW, plateH / natH)
      drawW = natW * s
      drawH = natH * s
      break
    }
  }

  const tokens = input.objectPosition.match(POSITION_TOKEN) ?? []
  const ox = parsePositionAxis(tokens[0], plateW, drawW)
  const oy = parsePositionAxis(tokens[1] ?? tokens[0], plateH, drawH)

  const sx = input.viewWidth > 0 && input.lensWidth > 0 ? input.lensWidth / input.viewWidth : 1
  const sy = input.viewHeight > 0 && input.lensHeight > 0 ? input.lensHeight / input.viewHeight : 1

  return {
    x: (input.plateLeft + ox - input.lensLeft) / sx,
    y: (input.plateTop + oy - input.lensTop) / sy,
    width: drawW / sx,
    height: drawH / sy,
  }
}

export function buildGlassClipShapeMarkup(
  width: number,
  height: number,
  corners: GlassLensCorners,
  ellipse?: boolean,
): string {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  if (ellipse) {
    return `<ellipse cx="${n(w * 0.5)}" cy="${n(h * 0.5)}" rx="${n(w * 0.5)}" ry="${n(h * 0.5)}"/>`
  }
  const { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl } =
    resolveCssCornerRadii(corners, { width: w, height: h })
  if (
    Math.abs(tl - tr) < 0.05 &&
    Math.abs(tr - br) < 0.05 &&
    Math.abs(br - bl) < 0.05
  ) {
    return `<rect x="0" y="0" width="${n(w)}" height="${n(h)}" rx="${n(tl)}" ry="${n(tl)}"/>`
  }
  const path = [
    `M${n(tl)} 0`,
    `H${n(w - tr)}`,
    tr > 0 ? `A${n(tr)} ${n(tr)} 0 0 1 ${n(w)} ${n(tr)}` : '',
    `V${n(h - br)}`,
    br > 0 ? `A${n(br)} ${n(br)} 0 0 1 ${n(w - br)} ${n(h)}` : '',
    `H${n(bl)}`,
    bl > 0 ? `A${n(bl)} ${n(bl)} 0 0 1 0 ${n(h - bl)}` : '',
    `V${n(tl)}`,
    tl > 0 ? `A${n(tl)} ${n(tl)} 0 0 1 ${n(tl)} 0` : '',
    'Z',
  ]
    .filter(Boolean)
    .join('')
  return `<path d="${path}"/>`
}

function buildLayerClipCss(
  width: number,
  height: number,
  corners: GlassLensCorners,
  ellipse: boolean,
): string {
  if (ellipse) return 'ellipse(50% 50% at 50% 50%)'
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const { topLeft, topRight, bottomRight, bottomLeft } =
    resolveCssCornerRadii(corners, { width: w, height: h })
  return `inset(0 round ${n(topLeft)}px ${n(topRight)}px ${n(bottomRight)}px ${n(bottomLeft)}px)`
}

function cornersClose(a: GlassLensCorners, b: GlassLensCorners): boolean {
  return (
    Math.abs(a.topLeft - b.topLeft) < 0.05 &&
    Math.abs(a.topRight - b.topRight) < 0.05 &&
    Math.abs(a.bottomRight - b.bottomRight) < 0.05 &&
    Math.abs(a.bottomLeft - b.bottomLeft) < 0.05
  )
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

function restoreProp(el: HTMLElement, prop: string, value: string, priority: string): void {
  if (value) el.style.setProperty(prop, value, priority)
  else el.style.removeProperty(prop)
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
  readonly saved: readonly [prop: string, value: string, priority: string][]
}

interface LiveBox {
  readonly width: number
  readonly height: number
  readonly corners: GlassLensCorners
}

interface BakedState {
  readonly key: string
  readonly width: number
  readonly height: number
  readonly corners: GlassLensCorners
  readonly ellipse: boolean
  readonly displacementHref: string
  readonly displacementYHref: string | null
  readonly slices: GlassLensSlices | null
  readonly lightHref: string | null
  readonly shadeHref: string | null
  readonly maxOffset: number
  readonly lightMax: number
  readonly shadeMax: number
  readonly shadowShade: boolean
}

let nextSlot = 1

export class GlassLensBackdropHost {
  readonly id: string
  private readonly options: GlassLensBackdropOptions
  private readonly slot: string
  private backdrop: HTMLImageElement | null
  private overlay: GlassLensBackdropOverlay | null
  private scene: GlassLensBackdropScene | null
  private tint: string | null
  private host: HostState | null = null
  private baked: BakedState | null = null
  private liveBox: LiveBox | null = null
  private lastLens: Pick<GlassParams, 'dispersion' | 'frost'> = { dispersion: 0, frost: 0 }
  private readonly maps = new LensMapSet()
  private generation = 0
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
    this.options = options
    this.slot = `backdrop/${id}/${nextSlot++}`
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
        this.tint = isTransparentColor(tint) ? null : tint
      } else if (this.tint === null && computed && !isTransparentColor(computed.backgroundColor)) {
        this.tint = computed.backgroundColor
      }
      const saved: [string, string, string][] = [
        ['backdrop-filter', element.style.getPropertyValue('backdrop-filter'), element.style.getPropertyPriority('backdrop-filter')],
        ['-webkit-backdrop-filter', element.style.getPropertyValue('-webkit-backdrop-filter'), element.style.getPropertyPriority('-webkit-backdrop-filter')],
        ['background-color', element.style.getPropertyValue('background-color'), element.style.getPropertyPriority('background-color')],
      ]
      if (computed?.position === 'static') {
        saved.push(['position', element.style.getPropertyValue('position'), element.style.getPropertyPriority('position')])
        element.style.setProperty('position', 'relative')
      }
      if (!computed || computed.zIndex === 'auto') {
        saved.push(['z-index', element.style.getPropertyValue('z-index'), element.style.getPropertyPriority('z-index')])
        element.style.setProperty('z-index', '0')
      }
      element.style.setProperty('-webkit-backdrop-filter', 'none')
      element.style.setProperty('backdrop-filter', 'none')
      element.style.setProperty('background-color', 'transparent')

      const layer = element.ownerDocument.createElement('span')
      layer.setAttribute(BACKDROP_ATTR, 'true')
      layer.setAttribute('aria-hidden', 'true')
      layer.style.cssText =
        'position:absolute;inset:0;z-index:-1;display:block;border-radius:inherit;overflow:hidden;pointer-events:none'
      element.prepend(layer)
      this.host = { element, layer, saved }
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
    this.scene = scene
    if (this.baked && this.host) this.renderSvg()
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
    const normalized = isTransparentColor(tint) ? null : tint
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
      !this.scene && sameBlur && this.filterEl &&
      (this.motion !== null || patchDispersion(this.filterEl, this.baked.maxOffset, dispersion))
    this.lastLens = { dispersion, frost }
    if (scalesOnly) this.syncBackdrop()
    else this.renderSvg()
    return true
  }

  async update(input: GlassLensFilterInput): Promise<boolean> {
    if (this.disposed) return false
    const key = opticalKey(input, input.lens)
    const { dispersion, frost } = input.lens
    const box = this.activeBox()
    const generation = ++this.generation
    this.maps.cancel()
    if (this.baked?.key === key && box?.width === input.width && box.height === input.height) {
      // A → B → A must invalidate B even when the installed maps already match A.
      this.options.baker.cancel(this.slot)
      if (!this.setOptics(input.lens)) {
        if (this.scene) this.renderSvg()
        else this.syncBackdrop()
      }
      return true
    }

    const cornerShape = resolveSupportedGlassCornerShape(input.cornerShape)
    const maps = await this.options.baker.bake(
      this.slot,
      {
        width: input.width,
        height: input.height,
        corners: input.corners,
        ...(cornerShape ? { cornerShape } : {}),
        ...(input.ellipse ? { ellipse: true } : {}),
        ...(input.orientation ? { orientation: input.orientation } : {}),
        ...(input.innerShadows && input.innerShadows.length > 0
          ? { innerShadows: input.innerShadows }
          : {}),
        params: input.lens,
        density: input.density,
      },
      { slice: this.options.sliceMaps === true },
    )
    if (!maps || this.disposed || generation !== this.generation) return false

    return this.maps.replace(
      this.options.mapUrls,
      [maps.displacement, maps.displacementY, maps.light, maps.shade],
      ([displacementHref, displacementYHref, lightHref, shadeHref]) => {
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
          displacementHref,
          displacementYHref,
          slices: maps.slices ?? null,
          lightHref,
          shadeHref,
          maxOffset: maps.maxOffset,
          lightMax: maps.lightMax,
          shadeMax: maps.shadeMax,
          shadowShade: maps.shadowShade === true,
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
    return this.baked?.slices ?? null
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
        const boundsRect = boundsEl === backdrop && plateRect ? plateRect : boundsEl.getBoundingClientRect()
        if (boundsRect.width > 0 && boundsRect.height > 0) {
          overlayRect = computeOverlayImageRect(boundsRect, lensRect, box.width, box.height)
        }
      }
    }

    return { bg, overlay: overlayRect }
  }

  private renderSvg(): void {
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
    const sigma = this.lastLens.frost * GLASS_FROST_SIGMA_PER_UNIT
    const margin = Math.min(180, Math.ceil(sigma * 3 + baked.maxOffset + 2))
    let filterXml = glassLensFilterVariantMarkup(
      {
        id: filterId,
        x: 0,
        y: 0,
        width: box.width,
        height: box.height,
        displacementHref: baked.displacementHref,
        ...(baked.displacementYHref ? { displacementYHref: baked.displacementYHref } : {}),
        ...(baked.slices ? { slices: baked.slices } : {}),
        lightHref: baked.lightHref,
        shadeHref: baked.shadeHref,
        maxOffset: baked.maxOffset,
        lightMax: baked.lightMax,
        shadeMax: baked.shadeMax,
        shadowShade: baked.shadowShade,
        dispersion: this.lastLens.dispersion,
        frost: this.lastLens.frost,
        margin,
      },
      this.motion ?? 'full',
    )
    // Native backdrop CSS already includes blur. Inline SVG must supply its own.
    if (this.motion === 'frost' && sigma > 0) {
      filterXml = `<filter id="${filterId}" filterUnits="userSpaceOnUse" x="${-margin}" y="${-margin}" width="${n(box.width + 2 * margin)}" height="${n(box.height + 2 * margin)}" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="${Number(sigma.toFixed(4))}"/></filter>`
    }
    if (this.saturation !== 1) {
      // Apply saturation to the last filter result, before the separate tint layer.
      filterXml = filterXml.replace('</filter>', `<feColorMatrix type="saturate" values="${this.saturation}"/></filter>`)
    }
    const clipShape = buildGlassClipShapeMarkup(
      box.width,
      box.height,
      box.corners,
      baked.ellipse,
    )
    const layerClip = buildLayerClipCss(box.width, box.height, box.corners, baked.ellipse)
    host.layer.style.clipPath = layerClip
    host.layer.style.setProperty('-webkit-clip-path', layerClip)
    const w = n(box.width)
    const h = n(box.height)
    const tintFill = this.tint ?? 'none'
    const bgMarkup =
      this.backdrop && bgRect
        ? `<image data-glascii-img x="${n(bgRect.x)}" y="${n(bgRect.y)}" width="${n(bgRect.width)}" height="${n(bgRect.height)}" preserveAspectRatio="none"/>`
        : ''
    const overlayMarkup =
      overlayHref && overlayRect
        ? `<image data-glascii-overlay x="${n(overlayRect.x)}" y="${n(overlayRect.y)}" width="${n(overlayRect.width)}" height="${n(overlayRect.height)}" preserveAspectRatio="none"/>`
        : ''
    const sceneMarkup = this.scene
      ? `<g data-glascii-scene>${this.scene.renderMarkup(box.width, box.height, margin)}</g>`
      : ''
    // Atomic innerHTML swap guarantees WebKit parses <svg> fresh and invalidates its filter tree.
    const previous = this.scene ? host.layer.firstChild : null
    host.layer.innerHTML =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true" focusable="false" style="display:block;width:100%;height:100%;max-width:none;max-height:none;pointer-events:none;filter:none;transform:none">` +
      `<defs><clipPath id="${clipId}">${clipShape}</clipPath>${filterXml}</defs>` +
      `<g clip-path="url(#${clipId})">` +
      `<g filter="url(#${filterId})">` +
      bgMarkup +
      overlayMarkup +
      sceneMarkup +
      '</g>' +
      `<rect data-glascii-tint x="0" y="0" width="${w}" height="${h}" fill="${escapeXmlAttr(tintFill)}"/>` +
      '</g></svg>'

    // Scene code may need a connected group to measure. Roll back the actual
    // subtree before the pending image leases are released on a failed sync.
    const group = host.layer.querySelector<SVGGElement>('[data-glascii-scene]')
    if (this.scene && group) {
      try {
        this.scene.sync(group, box.width, box.height)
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
      if (this.svgOverlayEl && measured.overlay && !rectsClose(this.lastOverlayRect, measured.overlay)) {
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
    this.generation += 1
    this.options.baker.cancel(this.slot)
    this.maps.cancel()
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
    for (const [prop, value, priority] of host.saved) {
      if (prop === 'background-color' && host.element.style.backgroundColor !== 'transparent') continue
      restoreProp(host.element, prop, value, priority)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.cancelPendingUpdate()
    this.disposed = true
    this.detach()
    this.baked = null
    this.liveBox = null
    this.maps.dispose()
  }
}
