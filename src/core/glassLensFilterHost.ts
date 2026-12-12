// Shared document <svg><defs> host and per-lens <filter> variant switcher.

import type { GlassParams } from '../params.js'
import type { GlassLensBaker } from './glassLensBakeQueue.js'
import type { GlassLensCornerShape, GlassLensCorners, GlassLensOrientation } from './glassLensGeometry.js'
import {
  LensMapSet,
  type GlassLensMapUrls,
} from './glassLensMapCache.js'
import type { GlassLensInnerShadow } from './glassLensShadowBake.js'
import type { GlassLensSlices } from './glassLensSlices.js'
import {
  glassLensFilterVariantMarkup,
  patchDispersion,
  type GlassLensFilterInput as SvgInput,
  type GlassLensMotionTier,
} from './glassLensSvg.js'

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
  root?: Document | ShadowRoot
}

let nextSlot = 1

function parseFilter(
  input: SvgInput,
  variant: GlassLensFilterVariant,
  id: string,
  template = document.createElementNS(SVG_NS, 'svg'),
): SVGFilterElement {
  template.innerHTML = glassLensFilterVariantMarkup(input, variant)
  const element = template.firstElementChild
  if (!(element instanceof SVGFilterElement)) throw new Error('glass lens: filter markup did not parse')
  element.id = id
  return element
}

function lensDefs(root: Document | ShadowRoot = document): SVGDefsElement {
  const existing = root.querySelector<SVGDefsElement>(`svg[data-glascii-internal] > defs#${HOST_ID}`)
  if (existing) return existing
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
  const container = 'host' in root ? root : root.body ?? root.documentElement
  container.appendChild(svg)
  return defs
}

export class GlassLensFilter {
  readonly id: string
  private readonly options: GlassLensFilterOptions
  private generation = 0
  private readonly maps = new LensMapSet()
  private readonly slot: string
  private readonly mountedVariants: readonly GlassLensFilterVariant[]
  private elements: Partial<Record<GlassLensFilterVariant, SVGFilterElement>> | null = null
  private svgInput: SvgInput | null = null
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
    this.maps.cancel()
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
    return this.maps.replace(
      this.options.mapUrls,
      [maps.displacement, maps.displacementY, maps.light, maps.shade],
      ([displacementHref, displacementYHref, lightHref, shadeHref]) => {
        const svgInput = {
          // Assign the current variant id directly on the parsed element.
          id: '',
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
          const id = variant === active ? this.id : this.variantId(variant)
          elements[variant] = parseFilter(svgInput, variant, id, template)
        }
        const defs = lensDefs(this.options.root)
        const previous = this.elements
        // Replace in place so `this.id` never briefly dangles.
        for (const variant of this.mountedVariants) {
          const next = elements[variant]
          if (!next) continue
          const anchor = previous?.[variant]
          if (anchor?.parentNode === defs) anchor.replaceWith(next)
          else defs.appendChild(next)
        }
        this.svgInput = svgInput
        this.elements = elements
        this.slices = maps.slices ?? null
        this.bakedBox = { width: input.width, height: input.height }
      },
    )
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

  /** Only the full filter uses dispersion. Rebuild it only when the tap count changes. */
  setOptics({ dispersion }: Pick<GlassParams, 'dispersion'>, width: number, height: number): void {
    const input = this.svgInput
    const elements = this.elements
    const full = elements?.full
    if (!input || !elements || !full || input.dispersion === dispersion) return
    if (!patchDispersion(full, input.maxOffset, dispersion)) {
      const element = parseFilter({ ...input, width, height, dispersion }, 'full', full.id)
      full.replaceWith(element)
      elements.full = element
    }
    input.dispersion = dispersion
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

  cancelPendingUpdate(): void {
    this.generation += 1
    this.options.baker.cancel(this.slot)
    this.maps.cancel()
  }

  dispose(): void {
    if (this.disposed) return
    this.cancelPendingUpdate()
    this.disposed = true
    const defs = this.getActiveElement()?.parentNode
    for (const element of Object.values(this.elements ?? {})) element.remove()
    const container = defs?.parentElement
    if (defs && !defs.childElementCount && container?.hasAttribute('data-glascii-internal')) {
      container.remove()
    }
    this.elements = null
    this.slices = null
    this.svgInput = null
    this.bakedBox = null
    this.maps.dispose()
  }
}
