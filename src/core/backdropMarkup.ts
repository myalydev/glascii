import { GLASS_FROST_SIGMA_PER_UNIT, type GlassParams } from '../params.js'
import type { GlassLensCorners } from './glassLensGeometry.js'
import type { SvgMaps } from './hostBakes.js'
import { glassLensFilterVariantMarkup, type GlassLensMotionTier } from './glassLensSvg.js'
import {
  buildGlassClipShapeMarkup,
  buildLayerClipCss,
  roundSvg,
  type BackdropImageRect,
} from './backdropGeometry.js'

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export interface GlassLensBackdropScene {
  readonly renderMarkup: (width: number, height: number, margin: number) => string
  readonly sync: (group: SVGGElement, width: number, height: number) => void
}

export interface LiveBox {
  readonly width: number
  readonly height: number
  readonly corners: GlassLensCorners
}

interface BackdropFrame {
  filterId: string
  clipId: string
  box: LiveBox
  ellipse: boolean
  maps: SvgMaps
  lens: Pick<GlassParams, 'frost' | 'dispersion'>
  saturation: number
  motion: GlassLensMotionTier | null
  tint: string | null
  bgRect: BackdropImageRect | null
  overlayRect: BackdropImageRect | null
  scene: GlassLensBackdropScene | null
}

function imageLayer(name: 'img' | 'overlay', rect: BackdropImageRect | null) {
  if (!rect) return ''
  const { x, y, width, height } = rect
  return `<image data-glascii-${name} x="${roundSvg(x)}" y="${roundSvg(y)}" width="${roundSvg(width)}" height="${roundSvg(height)}" preserveAspectRatio="none"/>`
}

// Keep source URLs out of innerHTML. The host sets them on the parsed nodes.
export function buildBackdropMarkup({
  filterId,
  clipId,
  box,
  ellipse,
  maps,
  lens,
  saturation,
  motion,
  tint,
  bgRect,
  overlayRect,
  scene,
}: BackdropFrame) {
  const sigma = lens.frost * GLASS_FROST_SIGMA_PER_UNIT
  const margin = Math.min(180, Math.ceil(sigma * 3 + maps.maxOffset + 2))
  let filterXml = glassLensFilterVariantMarkup(
    {
      id: filterId,
      x: 0,
      y: 0,
      width: box.width,
      height: box.height,
      ...maps,
      dispersion: lens.dispersion,
      frost: lens.frost,
      margin,
    },
    motion ?? 'full',
  )
  // Native backdrop CSS already includes blur. Inline SVG must supply its own.
  if (motion === 'frost' && sigma > 0) {
    filterXml = `<filter id="${filterId}" filterUnits="userSpaceOnUse" x="${-margin}" y="${-margin}" width="${roundSvg(box.width + 2 * margin)}" height="${roundSvg(box.height + 2 * margin)}" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="${Number(sigma.toFixed(4))}"/></filter>`
  }
  if (saturation !== 1) {
    // Apply saturation to the last filter result, before the separate tint layer.
    filterXml = filterXml.replace(
      '</filter>',
      `<feColorMatrix type="saturate" values="${saturation}"/></filter>`,
    )
  }
  const clipShape = buildGlassClipShapeMarkup(box.width, box.height, box.corners, ellipse)
  const layerClip = buildLayerClipCss(box.width, box.height, box.corners, ellipse)
  const w = roundSvg(box.width)
  const h = roundSvg(box.height)
  const tintFill = tint ?? 'none'
  const sceneMarkup = scene
    ? `<g data-glascii-scene>${scene.renderMarkup(box.width, box.height, margin)}</g>`
    : ''
  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true" focusable="false" style="display:block;width:100%;height:100%;max-width:none;max-height:none;pointer-events:none;filter:none;transform:none">` +
    `<defs><clipPath id="${clipId}">${clipShape}</clipPath>${filterXml}</defs>` +
    `<g clip-path="url(#${clipId})">` +
    `<g filter="url(#${filterId})">` +
    imageLayer('img', bgRect) +
    imageLayer('overlay', overlayRect) +
    sceneMarkup +
    '</g>' +
    `<rect data-glascii-tint x="0" y="0" width="${w}" height="${h}" fill="${escapeXmlAttr(tintFill)}"/>` +
    '</g></svg>'
  return { markup, layerClip }
}
