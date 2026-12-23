import type { GlassLensSlices, GlassLensSliceRun } from './glassLensSlices.js'

export const MIN_RUN_LINES = 8
export const MAX_ATLAS_SHARE = 0.5

// A fractional end texel changes both the sampling pitch and the far edge.
// Check against the original bake, never against a preceding stretch.
export function canStretchAtlas(
  slices: GlassLensSlices | null,
  width: number,
  height: number,
  density: number,
): boolean {
  if (!slices?.analytical) return false
  const fits = (size: number, baked: number, pixels: number, run: GlassLensSliceRun | null) => {
    if (size === baked) return true
    const next = size * density
    return (
      run !== null &&
      baked * density === pixels &&
      Number.isInteger(next) &&
      run.end - run.start + 1 + next - pixels >= MIN_RUN_LINES
    )
  }
  return (
    fits(width, slices.bakedWidth, slices.width, slices.columns) &&
    fits(height, slices.bakedHeight, slices.height, slices.rows) &&
    slices.atlasWidth * slices.atlasHeight <=
      Math.round(width * density) * Math.round(height * density) * MAX_ATLAS_SHARE
  )
}

interface SliceSegment {
  readonly at: number
  readonly length: number
  readonly from: number
  readonly to: number
}

// Keeps corner pitch fixed while size > nearPx + farPx; collapses middle crop to 0 when compressed.
function sliceSegments(
  size: number,
  bakedSize: number,
  count: number,
  run: GlassLensSliceRun | null,
  atlas: number,
): SliceSegment[] {
  if (!run) return [{ at: 0, length: size, from: 0, to: size }]
  const bakedPitch = bakedSize / count
  const nearPx = (run.start + 1) * bakedPitch
  const farPx = (count - run.end) * bakedPitch
  const minSpan = nearPx + farPx
  if (size > minSpan + 1e-4) {
    const farStart = size - farPx
    const midSpan = farStart - nearPx
    return [
      { at: -2 * bakedPitch, length: atlas * bakedPitch, from: 0, to: nearPx },
      { at: nearPx, length: atlas * midSpan, from: nearPx, to: farStart },
      { at: size - atlas * bakedPitch, length: atlas * bakedPitch, from: farStart, to: size },
    ]
  }
  const scale = minSpan > 0 ? Math.max(0, size / minSpan) : 1
  const pitch = bakedPitch * scale
  const split = nearPx * scale
  return [
    { at: -2 * pitch, length: atlas * pitch, from: 0, to: split },
    { at: split, length: atlas * pitch, from: split, to: split },
    { at: size - atlas * pitch, length: atlas * pitch, from: split, to: size },
  ]
}

// Each end is sampled at the same pitch on both axes. A packed atlas stores
// two copies of the straight run at its start. A full map has it in the middle.
function capsuleSegments(
  size: number,
  diameter: number,
  pitch: number,
  atlas: number,
  packed: boolean,
  split: boolean,
): SliceSegment[] {
  if (!split) return [{ at: 0, length: size, from: 0, to: size }]
  const near = Math.floor(diameter / 2)
  const span = size - diameter
  const far = near + span
  const length = atlas * pitch
  const parts = [{ at: packed ? -2 * pitch : 0, length, from: 0, to: near }]
  if (span > 0) {
    // Keep the crop inside the straight run, or the central half-texel of a disc.
    const strip = packed
      ? atlas * span
      : (atlas * span) / Math.max(0.5, atlas - diameter / pitch - 2)
    parts.push({ at: packed ? near : (near + far - strip) / 2, length: strip, from: near, to: far })
  }
  parts.push({ at: size - length, length, from: far, to: size })
  return parts
}

export interface GlassLensSlicePiece {
  readonly image: {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  }
  readonly crop: {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  }
}

const n = (value: number) => Number(value.toFixed(4))

export function glassLensSlicePieces(
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  slices: GlassLensSlices,
): GlassLensSlicePiece[] {
  const diameter = Math.min(box.width, box.height)
  const bakedDiameter = Math.min(slices.bakedWidth, slices.bakedHeight)
  const segments = (
    size: number,
    baked: number,
    count: number,
    run: GlassLensSliceRun | null,
    atlas: number,
  ) =>
    slices.capsule
      ? capsuleSegments(
          size,
          diameter,
          (baked / count) * (diameter / bakedDiameter),
          atlas,
          run !== null,
          size > diameter || baked > bakedDiameter || run !== null,
        )
      : sliceSegments(size, baked, count, run, atlas)
  const columns = segments(
    box.width,
    slices.bakedWidth,
    slices.width,
    slices.columns,
    slices.atlasWidth,
  )
  const rows = segments(
    box.height,
    slices.bakedHeight,
    slices.height,
    slices.rows,
    slices.atlasHeight,
  )
  return rows.flatMap((row) =>
    columns.map((column) => {
      const left = n(box.x + column.from)
      const top = n(box.y + row.from)
      return {
        image: {
          x: n(box.x + column.at),
          y: n(box.y + row.at),
          width: n(column.length),
          height: n(row.length),
        },
        crop: {
          x: left,
          y: top,
          width: Math.max(0, n(n(box.x + column.to) - left)),
          height: Math.max(0, n(n(box.y + row.to) - top)),
        },
      }
    }),
  )
}

export type LensStrips<T> = readonly [column: T, row: T, center: T]

export function glassLensSlicedImage(
  href: string,
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  slices: GlassLensSlices,
  result: string,
  strips?: LensStrips<string>,
): string {
  const parts: string[] = []
  const merge: string[] = []
  const pieces = glassLensSlicePieces(box, slices)
  pieces.forEach(({ image, crop }, piece) => {
    const name = `${result}-${piece}`
    // In the middle row/column only the first texel repeats. Keep the atlas
    // origin and extent on the other axis, including fractional edge samples.
    const column = !slices.capsule && strips && pieces.length === 9 && piece % 3 === 1
    const row = !slices.capsule && strips && pieces.length === 9 && Math.floor(piece / 3) === 1
    const url = column ? (row ? strips[2] : strips[0]) : row ? strips[1] : href
    const axis = column ? (row ? 'xy' : 'x') : row ? 'y' : ''
    const marker = axis ? ` data-glascii-strip="${axis}"` : ''
    const width = column ? crop.width : image.width
    const height = row ? crop.height : image.height
    parts.push(
      `<feImage href="${url}"${marker} x="${image.x}" y="${image.y}" width="${width}" height="${height}" preserveAspectRatio="none" result="${name}-image"/>`,
      `<feOffset in="${name}-image" x="${crop.x}" y="${crop.y}" width="${crop.width}" height="${crop.height}" result="${name}"/>`,
    )
    merge.push(`<feMergeNode in="${name}"/>`)
  })
  parts.push(`<feMerge result="${result}">${merge.join('')}</feMerge>`)
  return parts.join('')
}
