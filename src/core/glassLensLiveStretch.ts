// Live-resize stretch controller for GlassLensFilter using cached <feImage>/<feOffset> attribute diffs.

import { GLASS_BEVEL_PX } from '../params.js'
import type { GlassLensCorners } from './glassLensGeometry.js'
import type { GlassLensFilter } from './glassLensFilterHost.js'
import { glassLensSlicePieces } from './pieces.js'
import type { GlassLensSlices } from './glassLensSlices.js'

interface CachedSliceTarget {
  readonly image: Element
  readonly crop: Element | null
  readonly strip: string
  imageX: string
  imageY: string
  imageW: string
  imageH: string
  cropX: string
  cropY: string
  cropW: string
  cropH: string
}

interface CachedUnslicedImage {
  readonly image: Element
  width: string
  height: string
}

interface ElementStretchCache {
  readonly userSpace: boolean
  readonly sliceTargets: readonly CachedSliceTarget[]
  readonly unslicedImages: readonly CachedUnslicedImage[]
  filterW: string
  filterH: string
  appliedW: number
  appliedH: number
}

function createElementCache(element: SVGFilterElement, sliced: boolean): ElementStretchCache {
  const userSpace = element.getAttribute('filterUnits') === 'userSpaceOnUse'
  const sliceTargets: CachedSliceTarget[] = []
  const unslicedImages: CachedUnslicedImage[] = []
  if (userSpace) {
    for (const image of element.querySelectorAll('feImage:not([data-glascii-img])')) {
      if (sliced) {
        const crop = image.nextElementSibling
        sliceTargets.push({
          image,
          crop,
          strip: image.getAttribute('data-glascii-strip') ?? '',
          imageX: image.getAttribute('x') ?? '',
          imageY: image.getAttribute('y') ?? '',
          imageW: image.getAttribute('width') ?? '',
          imageH: image.getAttribute('height') ?? '',
          cropX: crop?.getAttribute('x') ?? '',
          cropY: crop?.getAttribute('y') ?? '',
          cropW: crop?.getAttribute('width') ?? '',
          cropH: crop?.getAttribute('height') ?? '',
        })
      } else {
        unslicedImages.push({
          image,
          width: image.getAttribute('width') ?? '',
          height: image.getAttribute('height') ?? '',
        })
      }
    }
  }
  return {
    userSpace,
    sliceTargets,
    unslicedImages,
    filterW: element.getAttribute('width') ?? '',
    filterH: element.getAttribute('height') ?? '',
    appliedW: Number.NaN,
    appliedH: Number.NaN,
  }
}

function applyStretchToElement(
  element: SVGFilterElement,
  cache: ElementStretchCache,
  width: number,
  height: number,
  slices: GlassLensSlices | null,
  margin = 0,
): void {
  if (!cache.userSpace) return
  if (cache.appliedW === width && cache.appliedH === height) return
  cache.appliedW = width
  cache.appliedH = height
  const w = String(width + 2 * margin)
  const h = String(height + 2 * margin)
  if (cache.filterW !== w) { cache.filterW = w; element.setAttribute('width', w) }
  if (cache.filterH !== h) { cache.filterH = h; element.setAttribute('height', h) }
  if (slices) {
    const pieces = glassLensSlicePieces({ x: 0, y: 0, width, height }, slices)
    const pieceCount = pieces.length
    if (pieceCount === 0) return
    for (let index = 0; index < cache.sliceTargets.length; index += 1) {
      const target = cache.sliceTargets[index]
      const piece = pieces[index % pieceCount]
      if (!target || !piece) continue
      const { image, crop } = piece
      const ix = String(image.x)
      const iy = String(image.y)
      const iw = String(target.strip.includes('x') ? crop.width : image.width)
      const ih = String(target.strip.includes('y') ? crop.height : image.height)
      if (target.imageX !== ix) { target.imageX = ix; target.image.setAttribute('x', ix) }
      if (target.imageY !== iy) { target.imageY = iy; target.image.setAttribute('y', iy) }
      if (target.imageW !== iw) { target.imageW = iw; target.image.setAttribute('width', iw) }
      if (target.imageH !== ih) { target.imageH = ih; target.image.setAttribute('height', ih) }
      if (target.crop) {
        const cx = String(crop.x)
        const cy = String(crop.y)
        const cw = String(crop.width)
        const ch = String(crop.height)
        if (target.cropX !== cx) { target.cropX = cx; target.crop.setAttribute('x', cx) }
        if (target.cropY !== cy) { target.cropY = cy; target.crop.setAttribute('y', cy) }
        if (target.cropW !== cw) { target.cropW = cw; target.crop.setAttribute('width', cw) }
        if (target.cropH !== ch) { target.cropH = ch; target.crop.setAttribute('height', ch) }
      }
    }
    return
  }
  for (const target of cache.unslicedImages) {
    if (target.width !== w) { target.width = w; target.image.setAttribute('width', w) }
    if (target.height !== h) { target.height = h; target.image.setAttribute('height', h) }
  }
}

// Reuse the fixed-radius card's SVG between bakes. Replacing the filter
// automatically drops the old node references and their geometry cache.
const inlineCards = new WeakMap<SVGFilterElement, (w: number, h: number) => void>()

export function stretchInlineCard(
  filter: SVGFilterElement,
  slices: GlassLensSlices,
  width: number,
  height: number,
): boolean {
  let stretch = inlineCards.get(filter)
  if (!stretch) {
    const svg = filter.ownerSVGElement
    const clip = svg?.querySelector(':scope > defs > clipPath > rect')
    const background = svg?.querySelector(':scope > g > g[filter] > rect')
    const tint = svg?.querySelector(':scope > g > [data-glascii-tint]')
    if (!svg || !clip || !background || !tint) return false
    const nodes = [svg, clip, background, tint, ...filter.querySelectorAll('feDisplacementMap[width],feFlood[width]')]
    const margin = -Number(filter.getAttribute('x'))
    const cache = createElementCache(filter, true)
    stretch = (w, h) => {
      for (const node of nodes) {
        if (w !== cache.appliedW) node.setAttribute('width', String(w))
        if (h !== cache.appliedH) node.setAttribute('height', String(h))
      }
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
      applyStretchToElement(filter, cache, w, h, slices, margin)
    }
    inlineCards.set(filter, stretch)
  }
  stretch(width, height)
  return true
}

export interface GlassLensSliceableHost {
  getBakedBox(): { readonly width: number; readonly height: number } | null
  getSlices(): GlassLensSlices | null
}

export function glassLensNeedsSlicePromotion(
  host: GlassLensSliceableHost,
  width: number,
  height: number,
  corners?: GlassLensCorners,
  depth = 0,
): boolean {
  const baked = host.getBakedBox()
  if (!baked) return false
  const slices = host.getSlices()
  const reach = Math.max(GLASS_BEVEL_PX, depth)
  // Match glassLensSlices MAX_ATLAS_SHARE (50%) so promotion actually mints an atlas.
  const bandX = corners
    ? Math.max(corners.topLeft, corners.bottomLeft, reach) + Math.max(corners.topRight, corners.bottomRight, reach) + 2 * GLASS_BEVEL_PX + 8
    : 0
  const bandY = corners
    ? Math.max(corners.topLeft, corners.topRight, reach) + Math.max(corners.bottomLeft, corners.bottomRight, reach) + 2 * GLASS_BEVEL_PX + 8
    : 0
  const canSliceX = !corners || width >= bandX + 8
  const canSliceY = !corners || height >= bandY + 8
  const wantX = !slices?.columns && width > baked.width * 1.35 && canSliceX
  const wantY = !slices?.rows && height > baked.height * 1.35 && canSliceY
  if (!wantX && !wantY) return false
  if (corners) {
    const estAtlasW = slices?.columns || canSliceX ? bandX : width
    const estAtlasH = slices?.rows || canSliceY ? bandY : height
    if (estAtlasW * estAtlasH > width * height * 0.5) return false
  }
  return true
}

export interface GlassLensLiveStretch {
  stretchTo(filter: GlassLensFilter, width: number, height: number): boolean
  syncActive(filter: GlassLensFilter): void
  needsSlicePromotion(
    filter: GlassLensSliceableHost,
    width: number,
    height: number,
    corners?: GlassLensCorners,
    depth?: number,
  ): boolean
  reset(): void
}

export function createGlassLensLiveStretch(): GlassLensLiveStretch {
  const caches = new WeakMap<SVGFilterElement, ElementStretchCache>()
  let hasBox = false
  let boxW = 0
  let boxH = 0

  const apply = (filter: GlassLensFilter, width: number, height: number): boolean => {
    const element = filter.getActiveElement()
    if (!element) return false
    const slices = filter.getSlices()
    let cache = caches.get(element)
    if (!cache) {
      cache = createElementCache(element, slices !== null)
      caches.set(element, cache)
    }
    applyStretchToElement(element, cache, width, height, slices)
    return true
  }

  return {
    stretchTo(filter, width, height) {
      hasBox = true
      boxW = width
      boxH = height
      return apply(filter, width, height)
    },
    syncActive(filter) {
      if (!hasBox) return
      apply(filter, boxW, boxH)
    },
    needsSlicePromotion(filter, width, height, corners, depth = 0) {
      return glassLensNeedsSlicePromotion(filter, width, height, corners, depth)
    },
    reset() {
      hasBox = false
    },
  }
}
