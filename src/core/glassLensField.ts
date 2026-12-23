// Pure refractive lens field evaluator: displacement, rim light, and shade maps.

import { GLASS_BEVEL_PX, type GlassParams } from '../params.js'
import { NO_RUNS, runStepsCooperatively, runStepsSync, straightEdgeRuns } from './mapSteps.js'
import { resolveCssCornerRadii } from './cornerRadii.js'
import {
  clamp01,
  createGlassLensGeometryScratch,
  edgeNormal,
  ellipseDistance,
  ellipseNormal,
  glassLensCornerExponent,
  glassLensLightTravel,
  lensDistance,
  smoothStep,
  type GlassLensCornerShape,
  type GlassLensCorners,
  type GlassLensOrientation,
} from './glassLensGeometry.js'
import { packGlassLensGreyAlphaInPlace } from './glassLensPack.js'
import { packGlassLensInnerShadows, type GlassLensInnerShadow } from './glassLensShadowBake.js'

export interface GlassLensFieldInput {
  width: number
  height: number
  corners: GlassLensCorners
  cornerShape?: GlassLensCornerShape
  params: GlassParams
  density: number
  /** Export repeated displacement samples separately for frequently moving sliced lenses. */
  displacementStrips?: boolean
  orientation?: GlassLensOrientation
  ellipse?: boolean
  innerShadows?: readonly GlassLensInnerShadow[]
}

export interface GlassLensMaps {
  width: number
  height: number
  // Unsliced: Display-P3-immune Grey+Alpha (R=G=B=X, A=Y); 9-sliced: opaque greyscale X.
  displacement: Uint8ClampedArray<ArrayBuffer>
  // Opaque greyscale Y atlas when 9-sliced.
  displacementY?: Uint8ClampedArray<ArrayBuffer>
  light: Uint8ClampedArray<ArrayBuffer>
  // Inverted shade: 0 = shadeMax, 255 = none.
  shade: Uint8ClampedArray<ArrayBuffer>
  maxOffset: number
  lightMax: number
  shadeMax: number
  shadowShade: boolean
}

export interface GlassLensSampleAxes {
  readonly fullWidth: number
  readonly fullHeight: number
  readonly xs: Int32Array
  readonly ys: Int32Array
}

// Endian-safe 32-bit neutral fill words.
const NEUTRAL_RAW_WORD = new Uint32Array(new Uint8ClampedArray([127, 127, 127, 255]).buffer)[0] ?? 0
const DARK_WORD = new Uint32Array(new Uint8ClampedArray([0, 0, 0, 255]).buffer)[0] ?? 0
const WHITE_WORD = new Uint32Array(new Uint8ClampedArray([255, 255, 255, 255]).buffer)[0] ?? 0

function* lensMapStepsRaw(
  input: GlassLensFieldInput,
  axes?: GlassLensSampleAxes,
): Generator<void, GlassLensMaps> {
  const { params } = input
  const safeWidth = Number.isFinite(input.width) && input.width > 0 ? input.width : 1
  const safeHeight = Number.isFinite(input.height) && input.height > 0 ? input.height : 1
  const safeDensity = Number.isFinite(input.density) && input.density > 0 ? input.density : 1
  const squareEllipse = input.ellipse === true && Math.abs(safeWidth - safeHeight) <= 0.5
  const circleRadius = Math.min(safeWidth, safeHeight) * 0.5
  const corners = squareEllipse
    ? { topLeft: circleRadius, topRight: circleRadius, bottomRight: circleRadius, bottomLeft: circleRadius }
    : resolveCssCornerRadii(input.corners, { width: safeWidth, height: safeHeight })
  const n = squareEllipse ? 2 : glassLensCornerExponent(input.cornerShape)
  const fullWidth = axes ? axes.fullWidth : Math.max(1, Math.round(safeWidth * safeDensity))
  const fullHeight = axes ? axes.fullHeight : Math.max(1, Math.round(safeHeight * safeDensity))
  const width = axes ? axes.xs.length : fullWidth
  const height = axes ? axes.ys.length : fullHeight
  const texels = width * height
  const hx = safeWidth / 2
  const hy = safeHeight / 2
  const maxCorner = Math.max(corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft)
  const quadrantsOnly = maxCorner <= Math.min(hx, hy)
  // Circles use the rounded-rect field so their rim matches rounded-square geometry.
  const ellipse = input.ellipse === true && !squareEllipse
  const bevel = GLASS_BEVEL_PX
  const depth = params.depth
  const reach = Math.max(bevel, depth)
  const limit = 0.999 * depth
  const bevelPush = params.refraction * 0.2 * limit
  const travel = glassLensLightTravel(params.lightAngle, input.orientation)
  const lx = Math.cos(travel)
  const ly = Math.sin(travel)
  const maxOffset = Math.max(1e-3, Math.min(limit, depth * params.refraction), bevelPush)
  const toChannel = 127 / maxOffset
  const flatBelow = -(depth + bevel) - 1e-3

  const displacement = new Uint8ClampedArray(texels * 4)
  const light = new Uint8ClampedArray(texels * 4)
  const shade = new Uint8ClampedArray(texels * 4)
  const displacementWords = new Uint32Array(displacement.buffer)
  const lightWords = new Uint32Array(light.buffer)
  const shadeWords = new Uint32Array(shade.buffer)
  const block = 65_536
  for (let t = 0; t < texels; t += block) {
    const end = Math.min(t + block, texels)
    displacementWords.fill(NEUTRAL_RAW_WORD, t, end)
    lightWords.fill(DARK_WORD, t, end)
    shadeWords.fill(WHITE_WORD, t, end)
    yield
  }

  // Interior span strictly deeper than flatBelow and clear of corners; skipped on full-grid bakes.
  const verticalMargin = depth + bevel + 1 / safeDensity
  const bandMargin = Math.max(maxCorner, depth + bevel) + 1 / safeDensity
  const skipFullSpan = !axes && !ellipse && hx > bandMargin && hy > verticalMargin
  const skipStartX = skipFullSpan ? Math.ceil(bandMargin * safeDensity) : width
  const skipEndX = skipFullSpan ? fullWidth - Math.ceil(bandMargin * safeDensity) : 0
  const hasSkipRange = skipFullSpan && skipEndX > skipStartX
  const splay = params.splay
  const hasSplay = splay !== 0
  const depthRefraction = depth * params.refraction
  const lightIntensity = params.lightIntensity
  const hasLight = lightIntensity !== 0
  const innerShadows = !axes && input.innerShadows && input.innerShadows.length > 0 ? input.innerShadows : null
  const hasInnerShadows = innerShadows !== null

  const rampStart = -depth - bevel
  const rampSpan = Math.max(1e-5, depth)
  const onBevelStart = -bevel - 1e-4
  const onBevelSpan = Math.max(1e-5, -bevel * 0.3 - onBevelStart)
  const rimMaskStart = -bevel - 1e-3
  const rimMaskEnd = -bevel * 0.2
  const ramp2Start = -depth
  const ramp2Span = Math.max(1e-5, -bevel + 1e-4 - ramp2Start)
  // Keep 1.5px of exterior AA bleed past d=0, then fade corner spandrels to neutral
  // so shrinking CSS border-radius ahead of an async rebake never unmasks solid rim pixels.
  const outerFadeStart = 1.5
  const outerFadeEnd = 4.5

  const { x: repeatX, y: repeatY } = axes || ellipse || hasSplay
    ? NO_RUNS
    : straightEdgeRuns(width, height, corners, reach + bevel, safeDensity)
  const pxRow = new Float64Array(width)
  if (axes) {
    const xs = axes.xs
    for (let i = 0; i < width; i += 1) pxRow[i] = ((xs[i] ?? 0) + 0.5) / safeDensity - hx
  } else {
    for (let i = 0; i < width; i += 1) pxRow[i] = (i + 0.5) / safeDensity - hx
  }

  const scratch = createGlassLensGeometryScratch()
  const lightField = hasLight || hasInnerShadows ? new Float32Array(texels) : null
  const rimLightField = hasLight ? lightField : null
  let lightMax = 0
  let shadeMax = 0

  for (let j = 0; j < height; j += 1) {
    const srcY = axes ? (axes.ys[j] ?? 0) : j
    const py = (srcY + 0.5) / safeDensity - hy
    const rowInInterior = hasSkipRange && Math.abs(py) < hy - verticalMargin
    const rowOffset = j * width
    if (j >= repeatY && j < height - repeatY) {
      const previous = rowOffset - width
      displacementWords.copyWithin(rowOffset, previous, rowOffset)
      rimLightField?.copyWithin(rowOffset, previous, rowOffset)
      yield
      continue
    }
    const middle = rowInInterior ? skipStartX : repeatX
    for (let i = 0; i < width; i += 1) {
      if (i === middle) {
        if (!rowInInterior) {
          const from = rowOffset + i
          const to = rowOffset + width - middle
          displacementWords.fill(displacementWords[from - 1] ?? 0, from, to)
          rimLightField?.fill(rimLightField[from - 1] ?? 0, from, to)
        }
        i = width - middle - 1
        continue
      }
      const px = pxRow[i] ?? 0
      const d = ellipse ? ellipseDistance(px, py, hx, hy) : lensDistance(px, py, hx, hy, corners, n, quadrantsOnly, scratch)
      if (d < flatBelow || d >= outerFadeEnd) continue
      const outerMask = d <= outerFadeStart ? 1 : 1 - smoothStep(outerFadeStart, outerFadeEnd, d)
      const radius = scratch.ownerRadius
      const sx = scratch.ownerSx
      const sy = scratch.ownerSy
      const idx = rowOffset + i
      const o = idx * 4

      const ramp = d <= rampStart ? 0 : clamp01((d - rampStart) / rampSpan)
      const rampPow = ramp > 0 ? ramp * ramp * ramp * Math.sqrt(ramp) : 0
      const rawPush = rampPow * depthRefraction
      const rimPush = Math.min(limit, Math.max(-limit, rawPush))
      const onBevel = d <= onBevelStart ? 0 : clamp01((d - onBevelStart) / onBevelSpan)
      const bendRadius = Math.max(radius, reach)
      if (ellipse) ellipseNormal(px, py, hx, hy, scratch)
      else edgeNormal(px, py, hx, hy, bendRadius, radius, bevel, n, sx, sy, scratch)
      const ex = scratch.normalX
      const ey = scratch.normalY
      let nx = ex
      let ny = ey
      if (hasSplay) {
        const centreSquared = px * px + py * py
        const inverseCentre = centreSquared > 1e-10 ? 1 / Math.sqrt(centreSquared) : 0
        nx = ex + (px * inverseCentre - ex) * splay
        ny = ey + (py * inverseCentre - ey) * splay
      }
      const push = (onBevel > 0 ? rimPush + (bevelPush - rimPush) * onBevel : rimPush) * outerMask
      const rx = Math.round(127 - nx * push * toChannel)
      const ry = Math.round(127 - ny * push * toChannel)
      displacement[o] = Math.max(0, Math.min(254, rx))
      displacement[o + 1] = Math.max(0, Math.min(254, ry))

      if (rimLightField) {
        let rimLight = 0
        if (d > rimMaskStart) {
          if (!ellipse && bendRadius !== radius) edgeNormal(px, py, hx, hy, radius, radius, bevel, n, sx, sy, scratch)
          const facing = scratch.normalX * lx + scratch.normalY * ly
          const rimMask = smoothStep(rimMaskStart, rimMaskEnd, d)
          const key = smoothStep(0.35, 1, -facing)
          const fill = smoothStep(0.35, 1, facing) * 0.6
          rimLight = (key + fill) * rimMask
        }
        const ramp2 = d <= ramp2Start ? 0 : clamp01((d - ramp2Start) / ramp2Span)
        const shadeTerm = ramp2 > 0 ? ramp2 * ramp2 * (nx * lx + ny * ly) * 0.05 : 0
        const value = Math.fround(Math.min(1, Math.max(-1, (rimLight + shadeTerm) * lightIntensity * outerMask)))
        rimLightField[idx] = value
        if (!hasInnerShadows) {
          if (value > lightMax) lightMax = value
          else if (-value > shadeMax) shadeMax = -value
        }
      }
    }
    yield
  }
  if (innerShadows && lightField) {
    const packed = yield* packGlassLensInnerShadows(
      innerShadows,
      lightField,
      light,
      shade,
      { width: safeWidth, height: safeHeight, density: safeDensity },
      corners,
      n,
      ellipse,
      width,
      height,
    )
    return { width, height, displacement, light, shade, maxOffset, ...packed }
  }
  if (lightMax < 0.5 / 255) lightMax = 0
  if (shadeMax < 0.5 / 255) shadeMax = 0
  if (lightField && (lightMax > 0 || shadeMax > 0)) {
    for (let j = 0; j < height; j += 1) {
      if ((j & 15) === 0) yield
      const rowInInterior = hasSkipRange && Math.abs((j + 0.5) / safeDensity - hy) < hy - verticalMargin
      const rowOffset = j * width
      if (j >= repeatY && j < height - repeatY) {
        lightWords.copyWithin(rowOffset, rowOffset - width, rowOffset)
        shadeWords.copyWithin(rowOffset, rowOffset - width, rowOffset)
        continue
      }
      const middle = rowInInterior ? skipStartX : repeatX
      for (let i = 0; i < width; i += 1) {
        if (i === middle) {
          if (!rowInInterior) {
            const from = rowOffset + i
            const to = rowOffset + width - middle
            lightWords.fill(lightWords[from - 1] ?? DARK_WORD, from, to)
            shadeWords.fill(shadeWords[from - 1] ?? WHITE_WORD, from, to)
          }
          i = width - middle - 1
          continue
        }
        const value = lightField[rowOffset + i] ?? 0
        if (value === 0) continue
        const o = (rowOffset + i) * 4
        if (value > 0 && lightMax > 0) {
          const channel = (value / lightMax) * 255
          light[o] = channel
          light[o + 1] = channel
          light[o + 2] = channel
        } else if (value < 0 && shadeMax > 0) {
          const channel = 255 + (value / shadeMax) * 255
          shade[o] = channel
          shade[o + 1] = channel
          shade[o + 2] = channel
        }
      }
    }
  }
  return { width, height, displacement, light, shade, maxOffset, lightMax, shadeMax, shadowShade: false }
}

export function bakeGlassLensMapsRaw(input: GlassLensFieldInput, axes?: GlassLensSampleAxes): GlassLensMaps {
  return runStepsSync(lensMapStepsRaw(input, axes))
}

export function bakeGlassLensMapsRawCooperatively(
  input: GlassLensFieldInput,
  signal?: AbortSignal,
  axes?: GlassLensSampleAxes,
): Promise<GlassLensMaps> {
  return runStepsCooperatively(lensMapStepsRaw(input, axes), signal)
}

export function bakeGlassLensMaps(input: GlassLensFieldInput): GlassLensMaps {
  const raw = bakeGlassLensMapsRaw(input)
  packGlassLensGreyAlphaInPlace(raw.displacement)
  return raw
}
