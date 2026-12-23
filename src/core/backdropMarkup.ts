import { GLASS_FROST_SIGMA_PER_UNIT, type GlassParams } from '../params.js'
import type { GlassLensCornerShape, GlassLensCorners } from './glassLensGeometry.js'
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
  /** The scene's markup is independent of the box. sync handles size changes. */
  readonly resizeInPlace?: boolean
  readonly renderMarkup: (width: number, height: number, margin: number) => string
  readonly sync: (group: SVGGElement, width: number, height: number) => void
}

export interface LiveBox {
  readonly width: number
  readonly height: number
  readonly corners: GlassLensCorners
  readonly cornerShape?: GlassLensCornerShape | undefined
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
  preserveGradients: boolean
  opaqueBackdrop?: boolean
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
  preserveGradients,
  opaqueBackdrop,
  overlayRect,
  scene,
}: BackdropFrame) {
  const sigma = lens.frost * GLASS_FROST_SIGMA_PER_UNIT
  const margin = Math.min(180, Math.ceil(sigma * 3 + maps.maxOffset + 2))
  // Reading the photo through SourceGraphic first quantizes dark colors in WebKit.
  // Frost-only variants bypass displacement and still paint the original image.
  const direct = preserveGradients && bgRect && motion !== 'frost'
  let filterXml = glassLensFilterVariantMarkup(
    {
      id: filterId,
      x: 0,
      y: 0,
      width: box.width,
      height: box.height,
      ...maps,
      preserveGradients,
      ...(direct
        ? {
            backdropImage: {
              ...bgRect,
              composite: Boolean(scene || overlayRect),
              opaque: opaqueBackdrop,
            },
          }
        : {}),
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
  const clipShape = buildGlassClipShapeMarkup(
    box.width,
    box.height,
    box.corners,
    ellipse,
    box.cornerShape,
  )
  const layerClip = buildLayerClipCss(box.width, box.height, box.corners, ellipse, box.cornerShape)
  const w = roundSvg(box.width)
  const h = roundSvg(box.height)
  const tintFill = tint ?? 'none'
  const sceneMarkup = scene
    ? `<g data-glascii-scene>${scene.renderMarkup(box.width, box.height, margin)}</g>`
    : ''
  // Keep the filtered group measurable when the photo is a filter feImage or not yet available.
  const background =
    direct || (!bgRect && !overlayRect && !scene)
      ? `<rect width="${w}" height="${h}" fill="transparent"/>`
      : imageLayer('img', bgRect)
  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true" focusable="false" style="display:block;width:100%;height:100%;max-width:none;max-height:none;pointer-events:none;filter:none;transform:none">` +
    `<defs><clipPath id="${clipId}">${clipShape}</clipPath>${filterXml}</defs>` +
    `<g clip-path="url(#${clipId})">` +
    `<g filter="url(#${filterId})">` +
    background +
    imageLayer('overlay', overlayRect) +
    sceneMarkup +
    '</g>' +
    `<rect data-glascii-tint x="0" y="0" width="${w}" height="${h}" fill="${escapeXmlAttr(tintFill)}"/>` +
    '</g></svg>'
  return { markup, layerClip }
}
