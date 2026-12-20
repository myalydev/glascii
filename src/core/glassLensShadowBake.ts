// Plus-lighter / plus-darker inset shadow baking via 3-pass separable box blur.

import {
  clamp01,
  createGlassLensGeometryScratch,
  ellipseDistance,
  lensDistance,
  roundedBoxDistance,
  smoothStep,
  type GlassLensCornerExponent,
  type GlassLensCorners,
} from './glassLensGeometry.js'

export interface GlassLensInnerShadow {
  mode: 'plus-lighter' | 'plus-darker'
  amount: readonly [number, number, number]
  offsetX: number
  offsetY: number
  blur: number
  spread: number
}

const SHADOW_BLUR_MAX_SIGMA_TEXELS = 8

// Three odd box-blur widths approximating a Gaussian of σ texels.
function gaussianBoxes(sigma: number): [number, number, number] {
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1)
  let lower = Math.floor(ideal)
  if (lower % 2 === 0) lower -= 1
  const upper = lower + 2
  const lowerCount = Math.round((12 * sigma * sigma - 3 * lower * lower - 12 * lower - 9) / (-4 * lower - 4))
  return [0 < lowerCount ? lower : upper, 1 < lowerCount ? lower : upper, 2 < lowerCount ? lower : upper]
}

function boxPass(
  from: Float32Array,
  to: Float32Array,
  lines: number,
  length: number,
  lineStep: number,
  step: number,
  radius: number,
): void {
  const scale = 1 / (2 * radius + 1)
  const last = length - 1
  const fastInterior = 2 * radius + 1 < length
  const rightStart = last - radius + 1
  for (let line = 0; line < lines; line += 1) {
    const base = line * lineStep
    let sum = 0
    for (let k = -radius; k <= radius; k += 1) sum += from[base + Math.min(last, Math.max(0, k)) * step] ?? 0
    to[base] = sum * scale
    if (fastInterior) {
      const firstVal = from[base] ?? 0
      const lastVal = from[base + last * step] ?? 0
      for (let i = 1; i <= radius; i += 1) {
        sum += (from[base + (i + radius) * step] ?? 0) - firstVal
        to[base + i * step] = sum * scale
      }
      for (let i = radius + 1; i < rightStart; i += 1) {
        sum += (from[base + (i + radius) * step] ?? 0) - (from[base + (i - radius - 1) * step] ?? 0)
        to[base + i * step] = sum * scale
      }
      for (let i = rightStart; i < length; i += 1) {
        sum += lastVal - (from[base + (i - radius - 1) * step] ?? 0)
        to[base + i * step] = sum * scale
      }
    } else {
      for (let i = 1; i < length; i += 1) {
        sum += (from[base + Math.min(last, i + radius) * step] ?? 0) - (from[base + Math.max(0, i - radius - 1) * step] ?? 0)
        to[base + i * step] = sum * scale
      }
    }
  }
}

export interface InnerShadowBakeGeometry {
  readonly width: number
  readonly height: number
  readonly density: number
}

function* innerShadowCoverage(
  shadow: GlassLensInnerShadow,
  box: InnerShadowBakeGeometry,
  corners: GlassLensCorners,
  n: GlassLensCornerExponent,
  ellipse: boolean,
  mapWidth: number,
  mapHeight: number,
): Generator<void, Float32Array> {
  const density = Number.isFinite(box.density) && box.density > 0 ? box.density : 1
  const boxWidth = Number.isFinite(box.width) && box.width > 0 ? box.width : 1
  const boxHeight = Number.isFinite(box.height) && box.height > 0 ? box.height : 1
  const sigmaNode = Math.max(0, shadow.blur) / 2
  const gridDensity = density / Math.max(1, (sigmaNode * density) / SHADOW_BLUR_MAX_SIGMA_TEXELS)
  const sigma = sigmaNode * gridDensity
  const pad = Math.ceil(sigma * 3) + 2
  const gridWidth = Math.ceil(boxWidth * gridDensity) + 2 * pad
  const gridHeight = Math.ceil(boxHeight * gridDensity) + 2 * pad
  const hole = new Float32Array(gridWidth * gridHeight)
  const hx = boxWidth / 2 - shadow.spread
  const hy = boxHeight / 2 - shadow.spread
  if (hx > 0 && hy > 0) {
    const cx = boxWidth / 2 + shadow.offsetX
    const cy = boxHeight / 2 + shadow.offsetY
    // CSS spread radius easing: cubic ramp (1 + (r / grow - 1)^3) keeps square corners square.
    const grow = -shadow.spread
    const shrink = (radius: number) => {
      const r = grow <= 0
        ? Math.max(0, radius - shadow.spread)
        : radius >= grow ? radius + grow : radius + grow * (1 + (radius / grow - 1) ** 3)
      return Math.min(r, hx, hy)
    }
    const holeCorners = {
      topLeft: shrink(corners.topLeft),
      topRight: shrink(corners.topRight),
      bottomRight: shrink(corners.bottomRight),
      bottomLeft: shrink(corners.bottomLeft),
    }
    const texel = 1 / gridDensity
    const corner = Math.max(holeCorners.topLeft, holeCorners.topRight, holeCorners.bottomRight, holeCorners.bottomLeft)
    const pxRow = new Float64Array(gridWidth)
    const qxRow = new Float64Array(gridWidth)
    for (let i = 0; i < gridWidth; i += 1) {
      const px = (i - pad + 0.5) / gridDensity - cx
      pxRow[i] = px
      qxRow[i] = Math.abs(px) - hx
    }
    for (let j = 0; j < gridHeight; j += 1) {
      const py = (j - pad + 0.5) / gridDensity - cy
      const qy = Math.abs(py) - hy
      if (qy <= texel) {
        const rowOffset = j * gridWidth
        const yClear = qy < -corner - texel
        for (let i = 0; i < gridWidth; i += 1) {
          const qx = qxRow[i] ?? 0
          const rect = Math.max(qx, qy)
          if (rect > texel) continue
          if (!ellipse && rect < -texel && (qx < -corner - texel || yClear)) {
            hole[rowOffset + i] = 1
            continue
          }
          const px = pxRow[i] ?? 0
          const d = ellipse ? ellipseDistance(px, py, hx, hy) : roundedBoxDistance(px, py, hx, hy, holeCorners, n)
          hole[rowOffset + i] = clamp01(0.5 - d * gridDensity)
        }
      }
      if ((j & 63) === 0) yield
    }
  }
  if (sigma >= 0.25) {
    const spare = new Float32Array(hole.length)
    for (const kernel of gaussianBoxes(sigma)) {
      const radius = (kernel - 1) / 2
      if (radius === 0) continue
      boxPass(hole, spare, gridHeight, gridWidth, gridWidth, 1, radius)
      yield
      boxPass(spare, hole, gridWidth, gridHeight, 1, gridWidth, radius)
      yield
    }
  }
  const coverage = new Float32Array(mapWidth * mapHeight)
  const scale = gridDensity / density
  if (scale === 1) {
    for (let j = 0; j < mapHeight; j += 1) {
      const row = (j + pad) * gridWidth + pad
      const dst = j * mapWidth
      for (let i = 0; i < mapWidth; i += 1) coverage[dst + i] = 1 - (hole[row + i] ?? 0)
    }
    return coverage
  }
  const maxGridX = gridWidth - 1
  const maxGridY = gridHeight - 1
  const x0Table = new Int32Array(mapWidth)
  const x1Table = new Int32Array(mapWidth)
  const fxTable = new Float64Array(mapWidth)
  for (let i = 0; i < mapWidth; i += 1) {
    const gx = (i + 0.5) * scale + pad - 0.5
    const i0 = Math.floor(gx)
    x0Table[i] = Math.max(0, Math.min(maxGridX, i0))
    const i1 = i0 + 1
    x1Table[i] = Math.max(0, Math.min(maxGridX, i1))
    fxTable[i] = gx - i0
  }
  for (let j = 0; j < mapHeight; j += 1) {
    const gy = (j + 0.5) * scale + pad - 0.5
    const j0 = Math.floor(gy)
    const fy = gy - j0
    const y0 = Math.max(0, Math.min(maxGridY, j0))
    const j1 = j0 + 1
    const y1 = Math.max(0, Math.min(maxGridY, j1))
    const row0 = y0 * gridWidth
    const row1 = y1 * gridWidth
    const dst = j * mapWidth
    for (let i = 0; i < mapWidth; i += 1) {
      const x0 = x0Table[i] ?? 0
      const x1 = x1Table[i] ?? 0
      const fx = fxTable[i] ?? 0
      const h00 = hole[row0 + x0] ?? 0
      const h10 = hole[row0 + x1] ?? 0
      const h01 = hole[row1 + x0] ?? 0
      const h11 = hole[row1 + x1] ?? 0
      const top = h00 + (h10 - h00) * fx
      const bottom = h01 + (h11 - h01) * fx
      coverage[dst + i] = 1 - (top + (bottom - top) * fy)
    }
    if ((j & 63) === 0) yield
  }
  return coverage
}

export function* packGlassLensInnerShadows(
  shadows: readonly GlassLensInnerShadow[],
  lightField: Float32Array,
  light: Uint8ClampedArray,
  shade: Uint8ClampedArray,
  box: InnerShadowBakeGeometry,
  corners: GlassLensCorners,
  n: GlassLensCornerExponent,
  ellipse: boolean,
  mapWidth: number,
  mapHeight: number,
): Generator<void, { lightMax: number; shadeMax: number; shadowShade: boolean }> {
  const texels = mapWidth * mapHeight
  const stride = shadows.every(({ amount: [r, g, b] }) => r === g && g === b) ? 1 : 3
  const added = shadows.some((shadow) => shadow.mode === 'plus-lighter') ? new Float32Array(texels * stride) : null
  const taken = shadows.some((shadow) => shadow.mode === 'plus-darker') ? new Float32Array(texels * stride) : null
  for (const shadow of shadows) {
    const target = shadow.mode === 'plus-lighter' ? added : taken
    if (!target) continue
    const coverage = yield* innerShadowCoverage(shadow, box, corners, n, ellipse, mapWidth, mapHeight)
    if (stride === 1) {
      const amount = shadow.amount[0]
      for (let t = 0; t < texels; t += 1) {
        if ((t & 16_383) === 0) yield
        const m = coverage[t] ?? 0
        if (m > 0) target[t] = (target[t] ?? 0) + amount * m
      }
    } else {
      for (let channel = 0; channel < 3; channel += 1) {
        const amount = shadow.amount[channel] ?? 0
        for (let t = 0; t < texels; t += 1) {
          if ((t & 16_383) === 0) yield
          const m = coverage[t] ?? 0
          if (m > 0) target[t * 3 + channel] = (target[t * 3 + channel] ?? 0) + amount * m
        }
      }
    }
  }
  // Fade exterior corner spandrels past 1.5 px..4.5 px to match displacement and rim lighting.
  const outerFadeStart = 1.5
  const outerFadeEnd = 4.5
  const safeDensity = Number.isFinite(box.density) && box.density > 0 ? box.density : 1
  const hx = (Number.isFinite(box.width) && box.width > 0 ? box.width : 1) * 0.5
  const hy = (Number.isFinite(box.height) && box.height > 0 ? box.height : 1) * 0.5
  const maxCorner = Math.max(
    corners.topLeft,
    corners.topRight,
    corners.bottomRight,
    corners.bottomLeft,
  )
  if (ellipse || maxCorner > 0) {
    const quadrantsOnly = maxCorner <= Math.min(hx, hy)
    const scratch = createGlassLensGeometryScratch()
    const pxRow = new Float64Array(mapWidth)
    for (let i = 0; i < mapWidth; i += 1) pxRow[i] = (i + 0.5) / safeDensity - hx
    for (let j = 0; j < mapHeight; j += 1) {
      const py = (j + 0.5) / safeDensity - hy
      if (!ellipse && Math.abs(py) <= hy - maxCorner) continue
      const rowOffset = j * mapWidth
      for (let i = 0; i < mapWidth; i += 1) {
        const px = pxRow[i] ?? 0
        if (!ellipse && Math.abs(px) <= hx - maxCorner) continue
        const d = ellipse
          ? ellipseDistance(px, py, hx, hy)
          : lensDistance(px, py, hx, hy, corners, n, quadrantsOnly, scratch)
        if (d <= outerFadeStart) continue
        const mask = d >= outerFadeEnd ? 0 : 1 - smoothStep(outerFadeStart, outerFadeEnd, d)
        const t = rowOffset + i
        if (stride === 1) {
          if (added) added[t] = (added[t] ?? 0) * mask
          if (taken) taken[t] = (taken[t] ?? 0) * mask
        } else {
          const base = t * 3
          for (let channel = 0; channel < 3; channel += 1) {
            if (added) added[base + channel] = (added[base + channel] ?? 0) * mask
            if (taken) taken[base + channel] = (taken[base + channel] ?? 0) * mask
          }
        }
      }
      if ((j & 63) === 0) yield
    }
  }
  let lightMax = 0
  let shadeMax = 0
  if (stride === 1) {
    for (let t = 0; t < texels; t += 1) {
      if ((t & 16_383) === 0) yield
      const value = lightField[t] ?? 0
      const l = Math.max(0, value) + (added ? (added[t] ?? 0) : 0)
      const d = (value < 0 ? -value : 0) + (taken ? (taken[t] ?? 0) : 0)
      if (l > lightMax) lightMax = l
      if (d > shadeMax) shadeMax = d
    }
  } else {
    for (let t = 0; t < texels; t += 1) {
      if ((t & 16_383) === 0) yield
      const value = lightField[t] ?? 0
      const lit = Math.max(0, value)
      const shaded = value < 0 ? -value : 0
      const base = t * 3
      for (let channel = 0; channel < 3; channel += 1) {
        const l = added ? lit + (added[base + channel] ?? 0) : lit
        const d = taken ? shaded + (taken[base + channel] ?? 0) : shaded
        if (l > lightMax) lightMax = l
        if (d > shadeMax) shadeMax = d
      }
    }
  }
  if (lightMax < 0.5 / 255) lightMax = 0
  if (shadeMax < 0.5 / 255) shadeMax = 0
  const toLight = lightMax > 0 ? 255 / lightMax : 0
  const toShade = shadeMax > 0 ? 255 / shadeMax : 0
  if (toLight > 0 || toShade > 0) {
    if (stride === 1) {
      for (let t = 0; t < texels; t += 1) {
        if ((t & 16_383) === 0) yield
        const value = lightField[t] ?? 0
        const o = t * 4
        if (toLight > 0) {
          const lVal = (Math.max(0, value) + (added ? (added[t] ?? 0) : 0)) * toLight
          light[o] = lVal
          light[o + 1] = lVal
          light[o + 2] = lVal
        }
        // Shade map is inverted (255 = none).
        if (toShade > 0) {
          const sVal = 255 - ((value < 0 ? -value : 0) + (taken ? (taken[t] ?? 0) : 0)) * toShade
          shade[o] = sVal
          shade[o + 1] = sVal
          shade[o + 2] = sVal
        }
      }
    } else {
      for (let t = 0; t < texels; t += 1) {
        if ((t & 16_383) === 0) yield
        const value = lightField[t] ?? 0
        const lit = Math.max(0, value)
        const shaded = value < 0 ? -value : 0
        const o = t * 4
        const base = t * 3
        for (let channel = 0; channel < 3; channel += 1) {
          if (toLight > 0) light[o + channel] = (added ? lit + (added[base + channel] ?? 0) : lit) * toLight
          if (toShade > 0) shade[o + channel] = 255 - (taken ? shaded + (taken[base + channel] ?? 0) : shaded) * toShade
        }
      }
    }
  }
  return { lightMax, shadeMax, shadowShade: taken !== null && shadeMax > 0 }
}
