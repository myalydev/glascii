// Display-P3-immune SVG channel packing and direct Safari/Gecko optical bevel & specular SDF baker.

import { GLASS_BEVEL_PX } from '../params.js'
import { NO_RUNS, runStepsCooperatively, runStepsSync, straightEdgeRuns } from './mapSteps.js'
import { resolveCssCornerRadii } from './cornerRadii.js'
import type { GlassLensFieldInput } from './glassLensField.js'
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
} from './glassLensGeometry.js'

// Y ∈ [0..254] → alpha ∈ [127..255] (`127 + round(dy * 128 / 254)`).
const PACK_DY_ALPHA = Uint8Array.from({ length: 256 }, (_, dy) => 127 + Math.round((dy * 128) / 254))

export interface GlassLensSafariMaps {
  width: number
  height: number
  light: Uint8ClampedArray<ArrayBuffer> | null
  bevelMask: Uint8ClampedArray<ArrayBuffer> | null
  bevelBg: Uint8ClampedArray<ArrayBuffer> | null
}

// Display-P3-immune Grey+Alpha: R=G=B=dx ∈ [0..254], A=127+round(dy*128/254) ∈ [127..255].
export function packGlassLensGreyAlpha(rawDisplacement: Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(rawDisplacement.length)
  for (let i = 0; i < rawDisplacement.length; i += 4) {
    const dx = rawDisplacement[i] ?? 0
    const dy = rawDisplacement[i + 1] ?? 0
    out[i] = dx
    out[i + 1] = dx
    out[i + 2] = dx
    out[i + 3] = PACK_DY_ALPHA[dy] ?? 191
  }
  return out
}

export function packGlassLensGreyAlphaInPlace(
  rawDisplacement: Uint8ClampedArray<ArrayBuffer>,
): Uint8ClampedArray<ArrayBuffer> {
  for (let i = 0; i < rawDisplacement.length; i += 4) {
    const dx = rawDisplacement[i] ?? 0
    const dy = rawDisplacement[i + 1] ?? 0
    rawDisplacement[i + 1] = dx
    rawDisplacement[i + 2] = dx
    rawDisplacement[i + 3] = PACK_DY_ALPHA[dy] ?? 191
  }
  return rawDisplacement
}

// Two opaque (A=255) Display-P3-immune greyscale maps for seam-free 9-sliced <feMerge>.
export function splitGlassLensOpaqueXY(rawDisplacement: Uint8ClampedArray<ArrayBuffer>): {
  displacement: Uint8ClampedArray<ArrayBuffer>
  displacementY: Uint8ClampedArray<ArrayBuffer>
} {
  const displacement = new Uint8ClampedArray(rawDisplacement.length)
  const displacementY = new Uint8ClampedArray(rawDisplacement.length)
  for (let i = 0; i < rawDisplacement.length; i += 4) {
    const dx = rawDisplacement[i] ?? 0
    const dy = rawDisplacement[i + 1] ?? 0
    displacement[i] = dx
    displacement[i + 1] = dx
    displacement[i + 2] = dx
    displacement[i + 3] = 255
    displacementY[i] = dy
    displacementY[i + 1] = dy
    displacementY[i + 2] = dy
    displacementY[i + 3] = 255
  }
  return { displacement, displacementY }
}

function gaussianBand(t: number, center: number, width: number): number {
  const u = (t - center) / width
  return Math.exp(-(u * u))
}

function* safariLensMapSteps(input: GlassLensFieldInput): Generator<void, GlassLensSafariMaps> {
  const { params } = input
  const safeWidth = Number.isFinite(input.width) && input.width > 0 ? input.width : 1
  const safeHeight = Number.isFinite(input.height) && input.height > 0 ? input.height : 1
  const safeDensity = Number.isFinite(input.density) && input.density > 0 ? input.density : 1
  const width = Math.max(1, Math.round(safeWidth * safeDensity))
  const height = Math.max(1, Math.round(safeHeight * safeDensity))
  const refr = clamp01(params.refraction)
  const li = clamp01(params.lightIntensity)
  const disp = clamp01(params.dispersion)
  const hasBevel = refr > 0 && params.depth > 0
  const hasLight = li > 0.5 / 255

  if (!hasBevel && !hasLight) {
    return { width, height, light: null, bevelMask: null, bevelBg: null }
  }

  const squareEllipse = input.ellipse === true && Math.abs(safeWidth - safeHeight) <= 0.5
  const circleRadius = Math.min(safeWidth, safeHeight) * 0.5
  const corners = squareEllipse
    ? { topLeft: circleRadius, topRight: circleRadius, bottomRight: circleRadius, bottomLeft: circleRadius }
    : resolveCssCornerRadii(input.corners, { width: safeWidth, height: safeHeight })
  const n = squareEllipse ? 2 : glassLensCornerExponent(input.cornerShape)
  const hx = safeWidth / 2
  const hy = safeHeight / 2
  const maxCorner = Math.max(corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft)
  const quadrantsOnly = maxCorner <= Math.min(hx, hy)
  const ellipse = input.ellipse === true && !squareEllipse
  const bevel = GLASS_BEVEL_PX
  const depth = Math.max(1, params.depth)
  const effectiveDepth = Math.max(1, Math.min(depth, Math.min(hx, hy)))
  const reach = Math.max(bevel, effectiveDepth)
  const travel = glassLensLightTravel(params.lightAngle, input.orientation)
  const lx = Math.cos(travel)
  const ly = Math.sin(travel)
  const splay = params.splay
  const hasSplay = splay !== 0
  const bevelStrength = hasBevel ? (0.3 + 0.7 * refr) * Math.min(1, depth / 10) : 0
  const rimWidth = 1.55
  const activeDepth = (hasBevel ? Math.max(effectiveDepth, rimWidth) : rimWidth) + 1 / safeDensity

  const bytes = width * height * 4
  const maskOut = hasBevel ? new Uint8ClampedArray(bytes) : null
  const bevelOut = hasBevel ? new Uint8ClampedArray(bytes) : null
  const lightOut = hasLight ? new Uint8ClampedArray(bytes) : null
  let hasMaskPixels = false
  let hasBevelPixels = false
  let hasLightPixels = false

  const lightWords = lightOut && new Uint32Array(lightOut.buffer)
  const maskWords = maskOut && new Uint32Array(maskOut.buffer)
  const bevelWords = bevelOut && new Uint32Array(bevelOut.buffer)
  const { x: repeatX, y: repeatY } = ellipse || hasSplay
    ? NO_RUNS
    : straightEdgeRuns(width, height, corners, reach + bevel, safeDensity)
  const pxRow = new Float64Array(width)
  for (let i = 0; i < width; i += 1) pxRow[i] = (i + 0.5) / safeDensity - hx

  const scratch = createGlassLensGeometryScratch()
  const verticalMargin = activeDepth + 1 / safeDensity
  const bandMargin = Math.max(maxCorner, activeDepth) + 1 / safeDensity
  const canSkipFlatInterior = !ellipse && hx > bandMargin && hy > verticalMargin
  const skipStartX = canSkipFlatInterior ? Math.ceil(bandMargin * safeDensity) : width
  const skipEndX = canSkipFlatInterior ? width - Math.ceil(bandMargin * safeDensity) : 0
  const hasSkipRange = canSkipFlatInterior && skipEndX > skipStartX

  for (let j = 0; j < height; j += 1) {
    const py = (j + 0.5) / safeDensity - hy
    const rowInInterior = hasSkipRange && Math.abs(py) < hy - verticalMargin
    const rowOffset = j * width

    if (j >= repeatY && j < height - repeatY) {
      const previous = rowOffset - width
      lightWords?.copyWithin(rowOffset, previous, rowOffset)
      maskWords?.copyWithin(rowOffset, previous, rowOffset)
      bevelWords?.copyWithin(rowOffset, previous, rowOffset)
      yield
      continue
    }
    const middle = rowInInterior ? skipStartX : repeatX
    for (let i = 0; i < width; i += 1) {
      if (i === middle) {
        if (!rowInInterior) {
          const from = rowOffset + i
          const to = rowOffset + width - middle
          lightWords?.fill(lightWords[from - 1] ?? 0, from, to)
          maskWords?.fill(maskWords[from - 1] ?? 0, from, to)
          bevelWords?.fill(bevelWords[from - 1] ?? 0, from, to)
        }
        i = width - middle - 1
        continue
      }
      const px = pxRow[i] ?? 0
      const d = ellipse
        ? ellipseDistance(px, py, hx, hy)
        : lensDistance(px, py, hx, hy, corners, n, quadrantsOnly, scratch)
      if (d > 0.75 / safeDensity || d <= -activeDepth) continue

      const o = (rowOffset + i) * 4
      const radius = scratch.ownerRadius
      const sx = scratch.ownerSx
      const sy = scratch.ownerSy
      const bendRadius = Math.max(radius, reach)
      if (ellipse) ellipseNormal(px, py, hx, hy, scratch)
      else edgeNormal(px, py, hx, hy, bendRadius, radius, bevel, n, sx, sy, scratch)
      let nx = scratch.normalX
      let ny = scratch.normalY
      if (hasSplay) {
        const c2 = px * px + py * py
        const invC = c2 > 1e-10 ? 1 / Math.sqrt(c2) : 0
        nx = nx + (px * invC - nx) * splay
        ny = ny + (py * invC - ny) * splay
        const nLen = Math.hypot(nx, ny)
        if (nLen > 1e-6) {
          nx /= nLen
          ny /= nLen
        }
      }
      // dir = +1 on light-facing (top-left) rim, -1 on opposite internal-bounce (bottom-right) rim.
      const dir = -(nx * lx + ny * ly)
      const rimMask = d > -rimWidth ? smoothStep(-rimWidth, -0.2, d) : 0

      if (maskOut && bevelOut && d > -effectiveDepth) {
        const t = clamp01(1 + d / effectiveDepth)
        // Smooth convex bevel mask reaching 1.0 at the outer wall (keeps specular rim unattenuated in dual-sibling mode).
        const maskVal = Math.min(1, Math.max(t * t * Math.sqrt(t) * bevelStrength, hasLight ? rimMask : 0))
        if (maskVal > 0.5 / 255) {
          hasMaskPixels = true
          maskOut[o] = 255
          maskOut[o + 1] = 255
          maskOut[o + 2] = 255
          maskOut[o + 3] = Math.round(maskVal * 255)
        }

        // Whisper-clean optical edge shading (zero milky interior wash): subtle Fresnel sheen + dark refractive meniscus.
        const keySheen = smoothStep(0.74, 1, t) * smoothStep(0.14, 1, dir) * 0.085 * bevelStrength * (0.35 + 0.65 * li)
        const bounceSheen = smoothStep(0.8, 1, t) * smoothStep(0.2, 1, -dir) * 0.05 * bevelStrength * (0.35 + 0.65 * li)
        const fresnelLight = keySheen + bounceSheen

        const meniscus = smoothStep(0.42, 0.9, t) * (1 - 0.52 * smoothStep(0.92, 1, t))
        const darkRim = bevelStrength * meniscus * (0.042 + 0.068 * smoothStep(-0.1, 1, -dir))

        // Localized prismatic dispersion fringe hugging the outer curved wall.
        let prismA = 0
        let pr = 255
        let pg = 255
        let pb = 255
        if (disp > 0 && t > 0.48) {
          const arcGain = 0.28 + 0.72 * Math.abs(dir)
          const innerBand = gaussianBand(t, 0.78, 0.13)
          const outerBand = gaussianBand(t, 0.93, 0.085)
          const pScale = disp * bevelStrength * arcGain
          if (dir >= 0) {
            const wInner = innerBand * 0.14 * pScale
            const wOuter = outerBand * 0.16 * pScale
            prismA = Math.min(0.24, wInner + wOuter)
            if (prismA > 1e-4) {
              pr = (255 * wInner + 142 * wOuter) / (wInner + wOuter)
              pg = (192 * wInner + 224 * wOuter) / (wInner + wOuter)
              pb = (142 * wInner + 255 * wOuter) / (wInner + wOuter)
            }
          } else {
            const wInner = innerBand * 0.14 * pScale
            const wOuter = outerBand * 0.15 * pScale
            prismA = Math.min(0.24, wInner + wOuter)
            if (prismA > 1e-4) {
              pr = (122 * wInner + 212 * wOuter) / (wInner + wOuter)
              pg = (214 * wInner + 172 * wOuter) / (wInner + wOuter)
              pb = (255 * wInner + 255 * wOuter) / (wInner + wOuter)
            }
          }
        }

        const brightA = Math.min(1, fresnelLight + prismA * (1 - fresnelLight))
        const outA = Math.min(1, brightA + darkRim * (1 - brightA))
        if (outA > 0.5 / 255) {
          hasBevelPixels = true
          const rPremul = 255 * fresnelLight + pr * prismA * (1 - fresnelLight)
          const gPremul = 255 * fresnelLight + pg * prismA * (1 - fresnelLight)
          const bPremul = 255 * fresnelLight + pb * prismA * (1 - fresnelLight)
          bevelOut[o] = Math.min(255, Math.round(rPremul / outA))
          bevelOut[o + 1] = Math.min(255, Math.round(gPremul / outA))
          bevelOut[o + 2] = Math.min(255, Math.round(bPremul / outA))
          bevelOut[o + 3] = Math.round(outA * 255)
        }
      }

      if (lightOut && rimMask > 0) {
        let rimDir = dir
        if (!ellipse && bendRadius !== radius) {
          edgeNormal(px, py, hx, hy, radius, radius, bevel, n, sx, sy, scratch)
          rimDir = -(scratch.normalX * lx + scratch.normalY * ly)
        }
        // Razor-sharp 1.55 px optical specular edge matching the SVG lens field rim.
        const keyRim = smoothStep(0.2, 1, rimDir)
        const fillRim = smoothStep(0.24, 1, -rimDir)
        const alpha = Math.min(1, (keyRim * 0.96 + fillRim * 0.65 + 0.08) * rimMask * li)
        if (alpha > 0.5 / 255) {
          hasLightPixels = true
          lightOut[o] = 255
          lightOut[o + 1] = 255
          lightOut[o + 2] = 255
          lightOut[o + 3] = Math.round(alpha * 255)
        }
      }
    }
    yield
  }

  return {
    width,
    height,
    light: hasLightPixels ? lightOut : null,
    bevelMask: hasMaskPixels ? maskOut : null,
    bevelBg: hasBevelPixels ? bevelOut : null,
  }
}

export function bakeGlassLensSafariMapsRaw(input: GlassLensFieldInput): GlassLensSafariMaps {
  return runStepsSync(safariLensMapSteps(input))
}

export function bakeGlassLensSafariMapsRawCooperatively(
  input: GlassLensFieldInput,
  signal?: AbortSignal,
): Promise<GlassLensSafariMaps> {
  return runStepsCooperatively(safariLensMapSteps(input), signal)
}
