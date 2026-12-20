import type { GlassLensCornerShape, GlassLensCorners } from './glassLensGeometry.js'
import { resolveCssCornerRadii } from './cornerRadii.js'

const POSITION_TOKEN = /calc\([^)]*\)|[^\s]+/g
const POSITION_TERMS = /^calc\(\s*(-?[\d.]+)(%|px)\s*([+-])\s*([\d.]+)(%|px)\s*\)$/

export const roundSvg = (value: number) => Number(value.toFixed(3))

function parsePositionAxis(
  token: string | undefined,
  containerDim: number,
  contentDim: number,
): number {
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

export function rectsClose(a: BackdropImageRect | null, b: BackdropImageRect): boolean {
  return (
    a !== null &&
    Math.abs(a.x - b.x) < 0.05 &&
    Math.abs(a.y - b.y) < 0.05 &&
    Math.abs(a.width - b.width) < 0.05 &&
    Math.abs(a.height - b.height) < 0.05
  )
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

const SQUIRCLE_STEPS = 12
const SQUIRCLE_COS = Float64Array.from({ length: SQUIRCLE_STEPS + 1 }, (_, index) =>
  Math.sqrt(Math.cos((index / SQUIRCLE_STEPS) * Math.PI * 0.5)),
)
const SQUIRCLE_SIN = Float64Array.from({ length: SQUIRCLE_STEPS + 1 }, (_, index) =>
  Math.sqrt(Math.sin((index / SQUIRCLE_STEPS) * Math.PI * 0.5)),
)

function buildCornerShapePath(
  w: number,
  h: number,
  corners: GlassLensCorners,
  shape: GlassLensCornerShape,
): string {
  const { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl } = corners
  const corner = (
    radius: number,
    endX: number,
    endY: number,
    cx: number,
    cy: number,
    sx: number,
    sy: number,
    reverse: boolean,
  ) => {
    if (radius <= 0) return ''
    if (shape === 'bevel') return `L${roundSvg(endX)} ${roundSvg(endY)}`
    if (shape === 'squircle') {
      const pts: string[] = []
      for (let step = 1; step <= SQUIRCLE_STEPS; step += 1) {
        const idx = reverse ? SQUIRCLE_STEPS - step : step
        const x = cx + sx * radius * (SQUIRCLE_COS[idx] ?? 0)
        const y = cy + sy * radius * (SQUIRCLE_SIN[idx] ?? 0)
        pts.push(`L${roundSvg(x)} ${roundSvg(y)}`)
      }
      return pts.join('')
    }
    return `A${roundSvg(radius)} ${roundSvg(radius)} 0 0 1 ${roundSvg(endX)} ${roundSvg(endY)}`
  }
  return [
    `M${roundSvg(tl)} 0`,
    `H${roundSvg(w - tr)}`,
    corner(tr, w, tr, w - tr, tr, 1, -1, true),
    `V${roundSvg(h - br)}`,
    corner(br, w - br, h, w - br, h - br, 1, 1, false),
    `H${roundSvg(bl)}`,
    corner(bl, 0, h - bl, bl, h - bl, -1, 1, true),
    `V${roundSvg(tl)}`,
    corner(tl, tl, 0, tl, tl, -1, -1, false),
    'Z',
  ]
    .filter(Boolean)
    .join('')
}

export function buildGlassClipShapeMarkup(
  width: number,
  height: number,
  corners: GlassLensCorners,
  ellipse?: boolean,
  cornerShape?: GlassLensCornerShape,
): string {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  if (ellipse) {
    return `<ellipse cx="${roundSvg(w * 0.5)}" cy="${roundSvg(h * 0.5)}" rx="${roundSvg(w * 0.5)}" ry="${roundSvg(h * 0.5)}"/>`
  }
  const resolved = resolveCssCornerRadii(corners, { width: w, height: h })
  const shape = cornerShape ?? 'round'
  const { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl } = resolved
  if (
    shape === 'round' &&
    Math.abs(tl - tr) < 0.05 &&
    Math.abs(tr - br) < 0.05 &&
    Math.abs(br - bl) < 0.05
  ) {
    return `<rect x="0" y="0" width="${roundSvg(w)}" height="${roundSvg(h)}" rx="${roundSvg(tl)}" ry="${roundSvg(tl)}"/>`
  }
  return `<path d="${buildCornerShapePath(w, h, resolved, shape)}"/>`
}

export function buildLayerClipCss(
  width: number,
  height: number,
  corners: GlassLensCorners,
  ellipse: boolean,
  cornerShape?: GlassLensCornerShape,
): string {
  if (ellipse) return 'ellipse(50% 50% at 50% 50%)'
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const resolved = resolveCssCornerRadii(corners, { width: w, height: h })
  const { topLeft, topRight, bottomRight, bottomLeft } = resolved
  const shape = cornerShape ?? 'round'
  if (
    shape !== 'round' &&
    (topLeft > 0.05 || topRight > 0.05 || bottomRight > 0.05 || bottomLeft > 0.05)
  ) {
    return `path('${buildCornerShapePath(w, h, resolved, shape)}')`
  }
  return `inset(0 round ${roundSvg(topLeft)}px ${roundSvg(topRight)}px ${roundSvg(bottomRight)}px ${roundSvg(bottomLeft)}px)`
}

export function cornersClose(a: GlassLensCorners, b: GlassLensCorners): boolean {
  return (
    Math.abs(a.topLeft - b.topLeft) < 0.05 &&
    Math.abs(a.topRight - b.topRight) < 0.05 &&
    Math.abs(a.bottomRight - b.bottomRight) < 0.05 &&
    Math.abs(a.bottomLeft - b.bottomLeft) < 0.05
  )
}
