import type { GlassLensBakedImages } from './glassLensBake.js'
import type { GlassLensBaker } from './glassLensBakeQueue.js'
import type { GlassLensFilterInput } from './glassLensFilterHost.js'
import { LensMapSet, type GlassLensMapUrls } from './glassLensMapCache.js'
import { nextResourceId } from './lensRoot.js'
import { opticalKey } from './mapKey.js'

const ZERO = { topLeft: 0, topRight: 0, bottomLeft: 0, bottomRight: 0 }

// Sharing a radial field requires equal circular ends and a uniform straight
// section. Keep asymmetric, elliptical and position-dependent fields exact.
export function roundKey(input: GlassLensFilterInput): string | null {
  const { width, height, corners, lens } = input
  if (
    (input.ellipse && width !== height) ||
    (input.cornerShape && input.cornerShape !== 'round') ||
    lens.splay !== 0 ||
    input.innerShadows?.length
  )
    return null
  const r = Math.min(width, height) / 2
  if (Object.values(corners).some((value) => Math.abs(value - r) > 1e-6)) return null
  return opticalKey({ ...input, corners: ZERO }, lens)
}

function projection(maps: GlassLensBakedImages, width: number, height: number) {
  const slices = maps.slices ?? {
    width: maps.width,
    height: maps.height,
    atlasWidth: maps.width,
    atlasHeight: maps.height,
    bakedWidth: width,
    bakedHeight: height,
    columns: null,
    rows: null,
  }
  return { ...maps, slices: { ...slices, analytical: false, capsule: true } }
}

// Retain only the current gesture's working set. The original map supplies
// geometry immediately, including on the first resize before any disc exists.
export function createRoundResize(
  baker: GlassLensBaker,
  urls: GlassLensMapUrls,
  source: GlassLensBakedImages,
  box: { width: number; height: number },
  onReady: () => void,
  onError: (error: unknown) => void,
) {
  const slot = `round/${nextResourceId()}`
  const levels = new Map<number, { maps: GlassLensBakedImages; lease: LensMapSet }>()
  const initial = projection(source, box.width, box.height)
  const original = Math.min(initial.slices.bakedWidth, initial.slices.bakedHeight)
  const originalLease = new LensMapSet()
  const hold = (lease: LensMapSet, maps: GlassLensBakedImages) =>
    lease.replace(urls, [maps.displacement, maps.displacementY, maps.light, maps.shade], () => {})
  // The host already decoded these blobs. Keep a reference across preview swaps.
  void hold(originalLease, source).catch(onError)

  let disposed = false
  let loading: LensMapSet | null = null

  async function load(input: GlassLensFilterInput, d: number) {
    const lease = new LensMapSet()
    loading = lease
    try {
      const r = d / 2
      // Odd grids have a central row and column with exactly axial normals.
      const pixels = 2 * Math.floor(Math.min(384, d * input.density) / 2) + 1
      const maps = await baker.bake(slot, {
        width: d,
        height: d,
        density: pixels / d,
        params: input.lens,
        corners: { topLeft: r, topRight: r, bottomLeft: r, bottomRight: r },
        orientation: input.orientation,
      })
      if (!maps || disposed) return
      if (!(await hold(lease, maps)) || disposed) return
      if (levels.size >= 6) {
        const oldest = levels.entries().next().value
        if (oldest) {
          oldest[1].lease.dispose()
          levels.delete(oldest[0])
        }
      }
      levels.set(d, { maps: projection(maps, d, d), lease })
      loading = null
      // Re-measure rather than installing the box that requested this level.
      onReady()
    } finally {
      if (loading === lease) {
        loading = null
        lease.dispose()
      }
    }
  }

  return {
    select(input: GlassLensFilterInput) {
      const diameter = Math.min(input.width, input.height)
      let best: GlassLensBakedImages = initial
      let error = Math.abs(Math.log2(diameter / original))
      for (const [d, level] of levels) {
        const distance = Math.abs(Math.log2(diameter / d))
        if (distance < error) {
          best = level.maps
          error = distance
        }
      }
      // Eight levels per doubling. At most one bake is in flight, with no
      // speculative work on static lenses or on small changes in diameter.
      if (error > 1 / 16 && !loading) {
        const d = Math.round(2 ** (Math.round(8 * Math.log2(diameter)) / 8))
        if (!levels.has(d)) void load(input, d).catch(onError)
      }
      return best
    },
    dispose() {
      disposed = true
      if (loading) baker.cancel(slot)
      loading?.dispose()
      originalLease.dispose()
      for (const level of levels.values()) level.lease.dispose()
      levels.clear()
    },
  }
}
