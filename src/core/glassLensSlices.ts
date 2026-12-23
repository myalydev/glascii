// Nine-sliced lens atlases: Chromium viz serializes <feImage> bitmaps inline per compositor frame,
// so keeping only corners plus a 2-texel copy of repeating straight runs cuts per-frame transfer.

import { GLASS_BEVEL_PX } from '../params.js'
import { resolveCssCornerRadii } from './cornerRadii.js'
import type {
  GlassLensFieldInput,
  GlassLensMaps,
  GlassLensSampleAxes,
} from './glassLensField.js'
import { MIN_RUN_LINES, MAX_ATLAS_SHARE } from './pieces.js'
import { splitGlassLensOpaqueXY } from './glassLensPack.js'

export interface GlassLensSliceRun {
  readonly start: number
  readonly end: number
}

export interface GlassLensSlices {
  /** Only analytical runs have a proven stretchable interior across different sizes. */
  readonly analytical?: boolean
  /** Temporary projection of a circular or stadium-shaped field onto a new capsule. */
  readonly capsule?: boolean
  readonly width: number
  readonly height: number
  readonly bakedWidth: number
  readonly bakedHeight: number
  readonly atlasWidth: number
  readonly atlasHeight: number
  readonly columns: GlassLensSliceRun | null
  readonly rows: GlassLensSliceRun | null
}

function longestRun(count: number, equal: (a: number, b: number) => boolean): GlassLensSliceRun | null {
  let best: GlassLensSliceRun | null = null
  let start = 0
  for (let line = 1; line <= count; line += 1) {
    if (line < count && equal(line - 1, line)) continue
    const end = line - 1
    if (end - start + 1 >= MIN_RUN_LINES && (!best || end - start > best.end - best.start)) best = { start, end }
    start = line
  }
  return best
}

// Two copies of run.start lead the atlas so bilinear sampling over the stretched middle stays exact.
function atlasLines(count: number, run: GlassLensSliceRun | null): Int32Array {
  if (!run) return Int32Array.from({ length: count }, (_, line) => line)
  const lines = new Int32Array(run.start + 3 + (count - run.end))
  let at = 0
  lines[at++] = run.start
  lines[at++] = run.start
  for (let line = 0; line <= run.start; line += 1) lines[at++] = line
  for (let line = run.end; line < count; line += 1) lines[at++] = line
  return lines
}

// Direct analytical atlas when splay===0, !ellipse, and no innerShadows (avoids full-grid bake).
export function analyticalGlassLensSlicePlan(
  input: GlassLensFieldInput,
): { axes: GlassLensSampleAxes; slices: GlassLensSlices } | null {
  if (input.params.splay !== 0) return null
  if (
    !Number.isFinite(input.width) || input.width <= 0 ||
    !Number.isFinite(input.height) || input.height <= 0 ||
    !Number.isFinite(input.density) || input.density <= 0
  ) {
    return null
  }
  if (input.ellipse === true && Math.abs(input.width - input.height) > 0.5) return null
  if (input.innerShadows && input.innerShadows.length > 0) return null
  const fullWidth = Math.max(1, Math.round(input.width * input.density))
  const fullHeight = Math.max(1, Math.round(input.height * input.density))
  const circleRadius = Math.min(input.width, input.height) * 0.5
  const corners =
    input.ellipse === true
      ? {
          topLeft: circleRadius,
          topRight: circleRadius,
          bottomRight: circleRadius,
          bottomLeft: circleRadius,
        }
      : resolveCssCornerRadii(input.corners, { width: input.width, height: input.height })
  const reach = Math.max(GLASS_BEVEL_PX, input.params.depth)
  const band = (cornerA: number, cornerB: number) =>
    Math.ceil((Math.max(cornerA, cornerB, reach) + GLASS_BEVEL_PX) * input.density) + 2
  const colStart = band(corners.topLeft, corners.bottomLeft)
  const colEnd = fullWidth - 1 - band(corners.topRight, corners.bottomRight)
  const rowStart = band(corners.topLeft, corners.topRight)
  const rowEnd = fullHeight - 1 - band(corners.bottomLeft, corners.bottomRight)
  const columns: GlassLensSliceRun | null = colEnd - colStart + 1 >= MIN_RUN_LINES ? { start: colStart, end: colEnd } : null
  const rows: GlassLensSliceRun | null = rowEnd - rowStart + 1 >= MIN_RUN_LINES ? { start: rowStart, end: rowEnd } : null
  if (!columns && !rows) return null
  const xs = atlasLines(fullWidth, columns)
  const ys = atlasLines(fullHeight, rows)
  if (xs.length * ys.length > fullWidth * fullHeight * MAX_ATLAS_SHARE) return null
  return {
    axes: { fullWidth, fullHeight, xs, ys },
    slices: {
      analytical: true,
      width: fullWidth,
      height: fullHeight,
      bakedWidth: input.width,
      bakedHeight: input.height,
      atlasWidth: xs.length,
      atlasHeight: ys.length,
      columns,
      rows,
    },
  }
}

export function sliceGlassLensMaps(
  maps: GlassLensMaps,
  bakedWidth: number,
  bakedHeight: number,
): { maps: GlassLensMaps; slices: GlassLensSlices } | null {
  const { width, height } = maps
  const texels = width * height
  const words: Uint32Array[] = [new Uint32Array(maps.displacement.buffer, maps.displacement.byteOffset, texels)]
  if (maps.lightMax > 0) words.push(new Uint32Array(maps.light.buffer, maps.light.byteOffset, texels))
  if (maps.shadeMax > 0) words.push(new Uint32Array(maps.shade.buffer, maps.shade.byteOffset, texels))
  // Scan contiguous rows first, then skip the identical interior band when comparing columns.
  const rows = longestRun(height, (a, b) => {
    const from = a * width
    const to = b * width
    for (const map of words) {
      for (let x = 0; x < width; x += 1) if (map[from + x] !== map[to + x]) return false
    }
    return true
  })
  const rowSkipStart = rows ? (rows.start + 1) * width : texels
  const rowSkipEnd = rows ? (rows.end + 1) * width : texels
  const columns = longestRun(width, (a, b) => {
    for (const map of words) {
      for (let at = 0; at < rowSkipStart; at += width) if (map[at + a] !== map[at + b]) return false
      for (let at = rowSkipEnd; at < texels; at += width) if (map[at + a] !== map[at + b]) return false
    }
    return true
  })
  if (!columns && !rows) return null
  const xs = atlasLines(width, columns)
  const ys = atlasLines(height, rows)
  if (xs.length * ys.length > width * height * MAX_ATLAS_SHARE) return null
  const cut = (source: Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray<ArrayBuffer> => {
    const from = new Uint32Array(source.buffer, source.byteOffset, width * height)
    const atlas = new Uint8ClampedArray(xs.length * ys.length * 4)
    const to = new Uint32Array(atlas.buffer)
    for (let y = 0; y < ys.length; y += 1) {
      const row = (ys[y] ?? 0) * width
      for (let x = 0; x < xs.length; x += 1) to[y * xs.length + x] = from[row + (xs[x] ?? 0)] ?? 0
    }
    return atlas
  }
  const { displacement, displacementY } = splitGlassLensOpaqueXY(cut(maps.displacement))
  return {
    maps: {
      ...maps,
      width: xs.length,
      height: ys.length,
      displacement,
      displacementY,
      light: maps.lightMax > 0 ? cut(maps.light) : new Uint8ClampedArray(xs.length * ys.length * 4),
      shade: maps.shadeMax > 0 ? cut(maps.shade) : new Uint8ClampedArray(xs.length * ys.length * 4),
    },
    slices: {
      width,
      height,
      bakedWidth,
      bakedHeight,
      atlasWidth: xs.length,
      atlasHeight: ys.length,
      columns,
      rows,
    },
  }
}

export { glassLensSlicePieces, glassLensSlicedImage, type GlassLensSlicePiece } from './pieces.js'
