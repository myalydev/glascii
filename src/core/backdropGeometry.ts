import type { GlassLensCorners } from './glassLensGeometry.js'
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

export function buildGlassClipShapeMarkup(
  width: number,
  height: number,
  corners: GlassLensCorners,
  ellipse?: boolean,
): string {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  if (ellipse) {
    return `<ellipse cx="${roundSvg(w * 0.5)}" cy="${roundSvg(h * 0.5)}" rx="${roundSvg(w * 0.5)}" ry="${roundSvg(h * 0.5)}"/>`
  }
  const {
    topLeft: tl,
    topRight: tr,
    bottomRight: br,
    bottomLeft: bl,
  } = resolveCssCornerRadii(corners, { width: w, height: h })
  if (Math.abs(tl - tr) < 0.05 && Math.abs(tr - br) < 0.05 && Math.abs(br - bl) < 0.05) {
    return `<rect x="0" y="0" width="${roundSvg(w)}" height="${roundSvg(h)}" rx="${roundSvg(tl)}" ry="${roundSvg(tl)}"/>`
  }
  const path = [
    `M${roundSvg(tl)} 0`,
    `H${roundSvg(w - tr)}`,
    tr > 0 ? `A${roundSvg(tr)} ${roundSvg(tr)} 0 0 1 ${roundSvg(w)} ${roundSvg(tr)}` : '',
    `V${roundSvg(h - br)}`,
    br > 0 ? `A${roundSvg(br)} ${roundSvg(br)} 0 0 1 ${roundSvg(w - br)} ${roundSvg(h)}` : '',
    `H${roundSvg(bl)}`,
    bl > 0 ? `A${roundSvg(bl)} ${roundSvg(bl)} 0 0 1 0 ${roundSvg(h - bl)}` : '',
    `V${roundSvg(tl)}`,
    tl > 0 ? `A${roundSvg(tl)} ${roundSvg(tl)} 0 0 1 ${roundSvg(tl)} 0` : '',
    'Z',
  ]
    .filter(Boolean)
    .join('')
  return `<path d="${path}"/>`
}

export function buildLayerClipCss(
  width: number,
  height: number,
  corners: GlassLensCorners,
  ellipse: boolean,
): string {
  if (ellipse) return 'ellipse(50% 50% at 50% 50%)'
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const { topLeft, topRight, bottomRight, bottomLeft } = resolveCssCornerRadii(corners, {
    width: w,
    height: h,
  })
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
