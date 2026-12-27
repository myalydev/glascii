// SVG <filter> markup and CSS backdrop-filter chains for Chromium and Safari/Gecko lenses.

import {
  GLASS_DISPERSION_TO_ABERRATION,
  GLASS_FROST_SIGMA_PER_UNIT,
  type GlassParams,
} from '../params.js'
import { glassLensSlicedImage, type LensStrips } from './pieces.js'
import type { GlassLensSlices } from './glassLensSlices.js'

export interface GlassLensFilterInput {
  id: string
  x: number
  y: number
  width: number
  height: number
  displacementHref: string
  displacementYHref?: string | null
  strips?: { x: LensStrips<string>; y: LensStrips<string> }
  slices?: GlassLensSlices
  lightHref: string | null
  shadeHref: string | null
  maxOffset: number
  lightMax: number
  shadeMax: number
  shadowShade?: boolean
  dispersion: number
  frost: number
  margin?: number
  tentDispersion?: boolean
  preserveGradients?: boolean
  /** Photo bounds for the inline host. It sets the URL on the parsed feImage. */
  backdropImage?: { x: number; y: number; width: number; height: number; composite: boolean; opaque?: boolean }
}

export type GlassLensMotionTier = 'lens' | 'refraction' | 'frost'

const n = (value: number) => Number(value.toFixed(4))

// Shared 5-tap spectral tent weights centered at R=+0.5, G=0, B=-0.5.
const TENT_TAPS: readonly { readonly offset: number; readonly r: number; readonly g: number; readonly b: number }[] = [
  { offset: -0.75, r: 0, g: 0, b: 0.3333 },
  { offset: -0.375, r: 0, g: 0.1667, b: 0.5 },
  { offset: 0, r: 0.1667, g: 0.6666, b: 0.1667 },
  { offset: 0.375, r: 0.5, g: 0.1667, b: 0 },
  { offset: 0.75, r: 0.3333, g: 0, b: 0 },
]
const TENT_DISPERSION_MIN_SEPARATION_PX = 1.5

// Zero-neutral-bias slopes: [0..254] grey (127 -> 0.5) and [127..255] alpha (191 -> 0.5).
export const GREY_254_SLOPE = 1.003937
export const ALPHA_HALF_PACK_SLOPE = 1.992188
export const ALPHA_HALF_PACK_INTERCEPT = -0.992188
const OPAQUE_Y_TO_ALPHA_SLOPE = '0.503937'
const OPAQUE_Y_TO_ALPHA_INTERCEPT = '0.498039'

// CSS blur() runs before url(#id) so edges mirror rather than blurring transparent black inside SVG.
export function glassLensBackdrop(filterId: string, lens: GlassParams, saturation = 1): string {
  const parts: string[] = []
  const sigma = lens.frost * GLASS_FROST_SIGMA_PER_UNIT
  if (sigma > 0) parts.push(`blur(${n(sigma)}px)`)
  parts.push(`url(#${filterId})`)
  if (saturation !== 1) parts.push(`saturate(${n(saturation)})`)
  return parts.join(' ')
}

export function glassLensFallbackBackdrop(lens: GlassParams, saturation = 1): string {
  const parts = [`blur(${n(lens.frost * GLASS_FROST_SIGMA_PER_UNIT)}px)`]
  if (saturation !== 1) parts.push(`saturate(${n(saturation)})`)
  return parts.join(' ')
}

export function glassLensSafariBackdrop(lens: GlassParams, saturation = 1): string {
  const sigma = lens.frost * GLASS_FROST_SIGMA_PER_UNIT
  if (sigma <= 0) return 'none'
  const frostFactor = Math.min(1, sigma / 6)
  const strength = Math.min(1, Math.max(0, lens.refraction) / 0.5)
  const vibrancy = 1 + frostFactor * (0.18 + 0.14 * strength)
  const boostedSaturation = Math.min(1.85, saturation * vibrancy)
  const parts = [`blur(${n(sigma)}px)`]
  if (Math.abs(boostedSaturation - 1) > 0.005) parts.push(`saturate(${n(boostedSaturation)})`)
  if (frostFactor > 0.05 && strength > 0) parts.push(`brightness(${n(1 + 0.03 * frostFactor * strength)})`)
  return parts.join(' ')
}

export function glassLensSafariBevelBackdrop(lens: GlassParams, saturation = 1): string {
  const refr = Math.min(1, Math.max(0, lens.refraction))
  if (refr <= 0 || lens.depth <= 0) return 'none'
  const sigma = lens.frost * GLASS_FROST_SIGMA_PER_UNIT
  const frostFactor = Math.min(1, sigma / 8)
  const depthFactor = Math.min(1, lens.depth / 32)
  const bevelBlur = Math.min(8.5, 1.4 + refr * (2.6 + 3.8 * depthFactor))
  const totalBlur = sigma + bevelBlur
  const sat = Math.min(1.85, saturation * (1 + refr * (0.26 + 0.14 * depthFactor) + frostFactor * 0.14))
  const contrast = 1 + 0.085 * refr * (1 - 0.4 * frostFactor)
  const bright = 1 + 0.05 * refr + 0.02 * frostFactor
  return `blur(${n(totalBlur)}px) saturate(${n(sat)}) contrast(${n(contrast)}) brightness(${n(bright)})`
}

// Use the same rounded scales for initial markup and live dispersion edits.
export function bendScales(maxOffset: number, dispersion: number, tent = true): number[] {
  const aberration = dispersion * GLASS_DISPERSION_TO_ABERRATION
  const scale = 2 * maxOffset
  if (!(aberration >= 0.001)) return [n(scale)]
  if (tent && aberration * maxOffset > TENT_DISPERSION_MIN_SEPARATION_PX) {
    return TENT_TAPS.map(({ offset }) => n(scale * (1 + offset * aberration)))
  }
  return [n(scale * (1 + aberration / 2)), n(scale), n(scale * (1 - aberration / 2))]
}

export function patchDispersion(filter: SVGFilterElement, maxOffset: number, dispersion: number): boolean {
  const scales = bendScales(maxOffset, dispersion)
  const taps = filter.querySelectorAll('feDisplacementMap')
  if (taps.length !== scales.length) return false
  taps.forEach((tap, index) => {
    const scale = String(scales[index])
    if (tap.getAttribute('scale') !== scale) tap.setAttribute('scale', scale)
  })
  return true
}

function glassLensFilterMarkup(input: GlassLensFilterInput): string {
  const sigma = input.frost * GLASS_FROST_SIGMA_PER_UNIT
  const margin = input.margin ?? Math.ceil(sigma * 3 + input.maxOffset)
  const scales = bendScales(input.maxOffset, input.dispersion, input.tentDispersion)
  const box = `x="${n(input.x)}" y="${n(input.y)}" width="${n(input.width)}" height="${n(input.height)}"`
  const region = `x="${n(input.x - margin)}" y="${n(input.y - margin)}" width="${n(input.width + 2 * margin)}" height="${n(input.height + 2 * margin)}"`
  const plate = input.backdropImage
  // Keep the full source margin for blur and displacement reads. Only the
  // displaced outputs, and the white flood below, can stop at the lens edge.
  const bounds = plate?.opaque ? ` ${box}` : ''
  // Blur can introduce partial coverage at a wallpaper edge. Keep the
  // general alpha path for it and for all images of unknown opacity.
  const opaque = plate?.opaque && sigma === 0 && input.preserveGradients
  const base = plate ? 'backdrop' : 'SourceGraphic'
  const source = sigma > 0 ? 'frost' : base
  const bend = (index: number, result: string) =>
    `<feDisplacementMap${bounds} in="${source}" in2="bend" scale="${scales[index]}" xChannelSelector="R" yChannelSelector="G" result="${result}"/>`
  const only = (row: string, from: string, result: string) =>
    `<feColorMatrix in="${from}" type="matrix" values="${row} 0 0 0 1 0" result="${result}"/>`
  const image = (href: string, result: string, strips?: LensStrips<string>) => input.slices
    ? glassLensSlicedImage(href, input, input.slices, result, strips)
    : `<feImage href="${href}" ${box} preserveAspectRatio="none" result="${result}"/>`
  const composite = (from: string, map: string, amount: number, result: string) =>
    `<feComposite in="${from}" in2="${map}" operator="arithmetic" k1="0" k2="1" k3="${n(amount)}" k4="0" result="${result}"/>`
  const parts = [
    `<filter id="${input.id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB" ${region}>`,
    plate
      ? `<feImage data-glascii-img x="${n(plate.x)}" y="${n(plate.y)}" width="${n(plate.width)}" height="${n(plate.height)}" preserveAspectRatio="none" result="${plate.composite ? 'plate' : 'backdrop'}"/>`
      : '',
    plate?.composite ? '<feComposite in="SourceGraphic" in2="plate" operator="over" result="backdrop"/>' : '',
    sigma > 0 ? `<feGaussianBlur in="${base}" stdDeviation="${n(sigma)}" result="frost"/>` : '',
  ]
  // Display-P3 immunity: carry X in grey and Y in alpha until one final feColorMatrix unpack with A=1.
  if (input.displacementYHref) {
    parts.push(
      image(input.displacementHref, 'bendX', input.strips?.x),
      image(input.displacementYHref, 'bendY', input.strips?.y),
      `<feColorMatrix in="bendY" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${OPAQUE_Y_TO_ALPHA_SLOPE} 0 0 0 ${OPAQUE_Y_TO_ALPHA_INTERCEPT}" result="bendYA"/>`,
      '<feComposite in="bendX" in2="bendYA" operator="in" result="bendPacked"/>',
      `<feColorMatrix in="bendPacked" type="matrix" values="${GREY_254_SLOPE} 0 0 0 0 0 0 0 ${ALPHA_HALF_PACK_SLOPE} ${ALPHA_HALF_PACK_INTERCEPT} 0 0 0 0 0 0 0 0 0 1" result="bend"/>`,
    )
  } else {
    parts.push(
      image(input.displacementHref, 'bendRaw'),
      `<feColorMatrix in="bendRaw" type="matrix" values="${GREY_254_SLOPE} 0 0 0 0 0 0 0 ${ALPHA_HALF_PACK_SLOPE} ${ALPHA_HALF_PACK_INTERCEPT} 0 0 0 0 0 0 0 0 0 1" result="bend"/>`,
    )
  }
  const mix = (a: string, b: string, weight: number, result: string) =>
    `<feComposite in="${a}" in2="${b}" operator="arithmetic" k2="${weight}" k3="${1 - weight}" result="${result}"/>`
  const applyCoverage = (rgbResult: string, alphaResult: string) => [
    `<feColorMatrix in="${alphaResult}" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1 1" result="invAlpha"/>`,
    '<feFlood flood-color="#000000" result="alphaOne"/>',
    `<feComposite in="${rgbResult}" in2="alphaOne" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="rgbOpaque"/>`,
    '<feComposite in="rgbOpaque" in2="invAlpha" operator="arithmetic" k1="0" k2="1" k3="-1" k4="0" result="lens"/>',
  ]
  if (scales.length > 1) {
    if (scales.length === TENT_TAPS.length && !input.preserveGradients) {
      let acc = ''
      TENT_TAPS.forEach((tap, idx) => {
        const dName = `t${idx}`
        const mName = `m${idx}`
        // Keep A=1 on every tap so Skia premultiplication never zeroes RGB.
        parts.push(
          bend(idx, dName),
          `<feColorMatrix in="${dName}" type="matrix" values="${tap.r} 0 0 0 0 0 ${tap.g} 0 0 0 0 0 ${tap.b} 0 0 0 0 0 1 0" result="${mName}"/>`,
        )
        if (idx === 0) {
          acc = mName
        } else {
          const next = idx === TENT_TAPS.length - 1 ? 'rgbSum' : `a${idx}`
          parts.push(`<feComposite in="${acc}" in2="${mName}" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="${next}"/>`)
          acc = next
        }
      })
      parts.push(
        mix('t0', 't4', 0.5, 'aOuter'),
        mix('t1', 't3', 0.5, 'aInner'),
        mix('aOuter', 'aInner', 1 / 3, 'aSide'),
        mix('aSide', 't2', 2 / 3, 'avgAlpha'),
        ...applyCoverage('rgbSum', 'avgAlpha'),
      )
    } else {
      if (scales.length === TENT_TAPS.length) {
        // Blend at full intensity before extracting each channel. Quantizing
        // five separately weighted colors loses steps even on a flat field.
        // Equivalent tent weights are R = (1,3,2)/6, G = (1,4,1)/6, B = (2,3,1)/6.
        parts.push(
          ...scales.map((_, i) => bend(i, `t${i}`)),
          mix('t4', 't3', 2 / 5, 'outerRed'),
          mix('outerRed', 't2', 5 / 6, 'bentRed'),
          mix('t1', 't3', 1 / 2, 'outerGreen'),
          mix('outerGreen', 't2', 1 / 3, 'bentGreen'),
          mix('t0', 't1', 2 / 5, 'outerBlue'),
          mix('outerBlue', 't2', 5 / 6, 'bentBlue'),
        )
      } else {
        parts.push(bend(0, 'bentRed'), bend(1, 'bentGreen'), bend(2, 'bentBlue'))
      }
      parts.push(
        only('1 0 0 0 0 0 0 0 0 0 0 0 0 0 0', 'bentRed', 'red'),
        only('0 0 0 0 0 0 1 0 0 0 0 0 0 0 0', 'bentGreen', 'green'),
        only('0 0 0 0 0 0 0 0 0 0 0 0 1 0 0', 'bentBlue', 'blue'),
        '<feComposite in="red" in2="green" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="redGreen"/>',
        `<feComposite in="redGreen" in2="blue" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="${opaque ? 'lens' : 'rgbSum'}"/>`,
      )
      if (!opaque) {
        parts.push(
          mix('red', 'green', 0.5, 'rgAlpha'),
          mix('rgAlpha', 'blue', 2 / 3, 'avgAlpha'),
          ...applyCoverage('rgbSum', 'avgAlpha'),
        )
      }
    }
  } else {
    parts.push(bend(0, 'lens'))
  }
  let current = 'lens'
  if (input.lightHref && input.lightMax > 0) {
    parts.push(image(input.lightHref, 'lightRaw'))
    // Light adds directly to an already opaque pixel. Only transparent
    // inputs need the alpha mask to keep the unlit interior clear.
    if (!opaque) {
      parts.push(
        '<feColorMatrix in="lightRaw" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -0.3333 -0.3334 -0.3333 0 1" result="lightMask"/>',
        '<feComposite in="lightRaw" in2="lightMask" operator="arithmetic" k1="0" k2="1" k3="-1" k4="0" result="light"/>',
      )
    }
    parts.push(composite(current, opaque ? 'lightRaw' : 'light', input.lightMax, 'lit'))
    current = 'lit'
  }
  if (input.shadeHref && input.shadeMax > 0) {
    // Inverted shade map over #ffffff so partial coverage subtracts nothing and preserves alpha.
    parts.push(
      image(input.shadeHref, 'shadeMap'),
      `<feFlood${bounds} flood-color="#ffffff" result="unshaded"/>`,
      '<feComposite in="shadeMap" in2="unshaded" operator="over" result="shade"/>',
      `<feComposite in="${current}" in2="shade" operator="arithmetic" k1="0" k2="1" k3="${n(input.shadeMax)}" k4="${n(-input.shadeMax)}" result="shaded"/>`,
    )
  }
  parts.push('</filter>')
  return parts.join('')
}

export function glassLensFilterVariantMarkup(
  input: GlassLensFilterInput,
  variant: 'full' | GlassLensMotionTier,
): string {
  switch (variant) {
    case 'full':
      return glassLensFilterMarkup(input)
    case 'lens':
      return glassLensFilterMarkup({ ...input, dispersion: 0, shadeHref: input.shadowShade ? input.shadeHref : null })
    case 'refraction':
      return glassLensFilterMarkup({ ...input, dispersion: 0, lightHref: null, shadeHref: null })
    case 'frost':
      return `<filter id="${input.id}" filterUnits="objectBoundingBox" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feOffset in="SourceGraphic"/></filter>`
  }
}

export function glassLensFilterVariants(
  input: GlassLensFilterInput,
): Record<'full' | GlassLensMotionTier, string> {
  return {
    full: glassLensFilterVariantMarkup(input, 'full'),
    lens: glassLensFilterVariantMarkup(input, 'lens'),
    refraction: glassLensFilterVariantMarkup(input, 'refraction'),
    frost: glassLensFilterVariantMarkup(input, 'frost'),
  }
}

