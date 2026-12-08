// Shared document <svg><defs> host and per-lens <filter> variant switcher.

import type { GlassParams } from '../params.js'
import type { GlassLensBaker } from './glassLensBakeQueue.js'
import type { GlassLensCornerShape, GlassLensCorners, GlassLensOrientation } from './glassLensGeometry.js'
import {
  acquireGlassLensMap,
  type GlassLensMapLease,
  type GlassLensMapUrls,
} from './glassLensMapCache.js'
import type { GlassLensInnerShadow } from './glassLensShadowBake.js'
import type { GlassLensSlices } from './glassLensSlices.js'
import { glassLensFilterVariantMarkup, type GlassLensMotionTier } from './glassLensSvg.js'

export { supportsGlassLensBackdrop } from './glassLensMapCache.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const HOST_ID = 'glascii-lens-defs'

export type GlassLensFilterVariant = 'full' | GlassLensMotionTier
const GLASS_LENS_FILTER_VARIANTS: readonly GlassLensFilterVariant[] = ['full', 'lens', 'refraction', 'frost']

export interface GlassLensFilterInput {
  lens: GlassParams
  width: number
  height: number
  corners: GlassLensCorners
  cornerShape?: GlassLensCornerShape
  ellipse?: boolean
  orientation?: GlassLensOrientation
  density: number
  innerShadows?: readonly GlassLensInnerShadow[]
}

export interface GlassLensFilterOptions {
  baker: GlassLensBaker
  mapUrls: GlassLensMapUrls
  sliceMaps?: boolean
  variants?: readonly GlassLensFilterVariant[]
}

let nextSlot = 1

function lensDefs(): SVGDefsElement {
  const existing = document.getElementById(HOST_ID)
  if (existing instanceof SVGDefsElement) return existing
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', '0')
  svg.setAttribute('height', '0')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  svg.setAttribute('data-glascii-internal', 'true')
  svg.style.position = 'absolute'
  svg.style.width = '0'
  svg.style.height = '0'
  svg.style.overflow = 'hidden'
  svg.style.pointerEvents = 'none'
  const defs = document.createElementNS(SVG_NS, 'defs')
  defs.id = HOST_ID
  svg.appendChild(defs)
  ;(document.body ?? document.documentElement).appendChild(svg)
  return defs
}

export class GlassLensFilter {
  readonly id: string
  private readonly options: GlassLensFilterOptions
  private generation = 0
  private leases: GlassLensMapLease[] = []
  private pending = new Set<GlassLensMapLease[]>()
  private readonly slot: string
  private readonly mountedVariants: readonly GlassLensFilterVariant[]
  private elements: Partial<Record<GlassLensFilterVariant, SVGFilterElement>> | null = null
  private tier: GlassLensMotionTier | null = null
  private slices: GlassLensSlices | null = null
  private bakedBox: { width: number; height: number } | null = null
  private disposed = false

  constructor(id: string, options: GlassLensFilterOptions) {
    this.id = id
    this.options = options
    this.slot = `${id}/${nextSlot++}`
    this.mountedVariants = options.variants && options.variants.length > 0
      ? Array.from(new Set(options.variants))
      : GLASS_LENS_FILTER_VARIANTS
  }

  async update(input: GlassLensFilterInput): Promise<boolean> {
    if (this.disposed) return false
    const generation = ++this.generation
    this.releasePending()
    const maps = await this.options.baker.bake(this.slot, {
      width: input.width,
      height: input.height,
      corners: input.corners,
      ...(input.cornerShape ? { cornerShape: input.cornerShape } : {}),
      ...(input.ellipse ? { ellipse: true } : {}),
      ...(input.orientation ? { orientation: input.orientation } : {}),
      ...(input.innerShadows && input.innerShadows.length > 0 ? { innerShadows: input.innerShadows } : {}),
      params: input.lens,
      density: input.density,
    }, { slice: this.options.sliceMaps === true })
    if (!maps || this.disposed || generation !== this.generation) return false
    const kind = this.options.mapUrls
    const displacementLease = acquireGlassLensMap(maps.displacement, kind)
    const displacementYLease = maps.displacementY ? acquireGlassLensMap(maps.displacementY, kind) : null
    const lightLease = maps.light ? acquireGlassLensMap(maps.light, kind) : null
    const shadeLease = maps.shade ? acquireGlassLensMap(maps.shade, kind) : null
    const fresh: GlassLensMapLease[] = [displacementLease]
    if (displacementYLease) fresh.push(displacementYLease)
    if (lightLease) fresh.push(lightLease)
    if (shadeLease) fresh.push(shadeLease)
    this.pending.add(fresh)
    let displacementHref: string
    let displacementYHref: string | null
    let lightHref: string | null
    let shadeHref: string | null
    try {
      ;[displacementHref, displacementYHref, lightHref, shadeHref] = await Promise.all([
        displacementLease.url,
        displacementYLease ? displacementYLease.url : null,
        lightLease ? lightLease.url : null,
        shadeLease ? shadeLease.url : null,
      ])
    } catch (error) {
      for (const lease of fresh) lease.release()
      if (this.disposed || generation !== this.generation) return false
      throw error
    } finally {
      this.pending.delete(fresh)
    }
    if (this.disposed || generation !== this.generation) {
      for (const lease of fresh) lease.release()
      return false
    }
    const svgInput = {
      id: this.id,
      x: 0,
      y: 0,
      width: input.width,
      height: input.height,
      displacementHref,
      ...(displacementYHref ? { displacementYHref } : {}),
      ...(maps.slices ? { slices: maps.slices } : {}),
      lightHref,
      shadeHref,
      maxOffset: maps.maxOffset,
      lightMax: maps.lightMax,
      shadeMax: maps.shadeMax,
      shadowShade: maps.shadowShade,
      dispersion: input.lens.dispersion,
      // Frost stays in CSS backdrop-filter blur() so edges mirror instead of ringing dark.
      frost: 0,
      margin: 0,
    }
    const active = this.resolveMountedVariant(this.tier)
    const elements: Partial<Record<GlassLensFilterVariant, SVGFilterElement>> = {}
    const template = document.createElementNS(SVG_NS, 'svg')
    for (const variant of this.mountedVariants) {
      template.innerHTML = glassLensFilterVariantMarkup(svgInput, variant)
      const element = template.firstElementChild
      if (!(element instanceof SVGFilterElement)) {
        for (const lease of fresh) lease.release()
        throw new Error('glass lens: filter markup did not parse')
      }
      element.id = variant === active ? this.id : this.variantId(variant)
      elements[variant] = element
    }
    const defs = lensDefs()
    const previous = this.elements
    // Replace in place so `this.id` never briefly dangles.
    for (const variant of this.mountedVariants) {
      const next = elements[variant]
      if (!next) continue
      const anchor = previous?.[variant]
      if (anchor?.isConnected) anchor.replaceWith(next)
      else defs.appendChild(next)
    }
    this.elements = elements
    this.slices = maps.slices ?? null
    this.bakedBox = { width: input.width, height: input.height }
    const stale = this.leases
    this.leases = fresh
    for (const lease of stale) lease.release()
    return true
  }

  private resolveMountedVariant(tier: GlassLensMotionTier | null): GlassLensFilterVariant {
    const wanted: GlassLensFilterVariant = tier ?? 'full'
    if (this.mountedVariants.includes(wanted)) return wanted
    return this.mountedVariants[0] ?? 'full'
  }

  getActiveElement(): SVGFilterElement | null {
    return this.elements?.[this.resolveMountedVariant(this.tier)] ?? null
  }

  getSlices(): GlassLensSlices | null {
    return this.slices
  }

  getBakedBox(): { readonly width: number; readonly height: number } | null {
    return this.bakedBox
  }

  setMotion(tier: GlassLensMotionTier | null): void {
    if (tier === this.tier) return
    const from = this.resolveMountedVariant(this.tier)
    const to = this.resolveMountedVariant(tier)
    this.tier = tier
    if (!this.elements || from === to) return
    const fromEl = this.elements[from]
    const toEl = this.elements[to]
    if (!fromEl || !toEl) return
    // Release the active id before assigning it to the target variant.
    fromEl.id = this.variantId(from)
    toEl.id = this.id
  }

  private variantId(variant: GlassLensFilterVariant): string {
    return `${this.id}--${variant}`
  }

  private releasePending(): void {
    for (const leases of this.pending) {
      for (const lease of leases) lease.release()
    }
    this.pending.clear()
  }

  cancelPendingUpdate(): void {
    this.generation += 1
    this.options.baker.cancel(this.slot)
    this.releasePending()
  }

  dispose(): void {
    if (this.disposed) return
    this.cancelPendingUpdate()
    this.disposed = true
    for (const element of Object.values(this.elements ?? {})) element.remove()
    this.elements = null
    this.slices = null
    this.bakedBox = null
    for (const lease of this.leases) lease.release()
    this.leases = []
  }
}
