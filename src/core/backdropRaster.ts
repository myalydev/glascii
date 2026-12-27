// Reuse the installed, packed maps. No second field bake, worker or network request.
import type { SvgMaps } from './hostBakes.js'
import {
  ALPHA_HALF_PACK_SLOPE,
  ALPHA_HALF_PACK_INTERCEPT,
  GREY_254_SLOPE,
  bendScales,
} from './glassLensSvg.js'

// SVG stores SourceGraphic in premultiplied linear bytes before compositing
// in sRGB. Reproduce that round trip when Canvas only exposes sRGB.
let premultiplied: Uint8ClampedArray | undefined

function buildForegroundTable() {
  const table = new Uint8ClampedArray(256 * 256)
  for (let channel = 0; channel < 256; channel++) {
    const s = channel / 255
    const linear = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    for (let alpha = 1; alpha < 256; alpha++) {
      const value = Math.round(linear * alpha) / alpha
      const rgb = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055
      table[alpha * 256 + channel] = rgb * alpha
    }
  }
  return table
}

export function blendForeground(base: Uint8ClampedArray, front: Uint8ClampedArray) {
  premultiplied ??= buildForegroundTable()
  const table = premultiplied
  for (let i = 0; i < front.length; i += 4) {
    const alpha = front[i + 3]
    if (!alpha) continue
    const row = alpha * 256
    const remaining = 255 - alpha
    for (let c = i; c < i + 3; c++) {
      const src = table[row + (front[c] ?? 0)] ?? 0
      base[c] = src + Math.round(((base[c] ?? 0) * remaining) / 255)
    }
  }
}

function readMap(ctx: CanvasRenderingContext2D, href: string, width: number, height: number) {
  const image = ctx.canvas.ownerDocument.createElement('img')
  image.src = href
  if (!image.complete || !image.naturalWidth) return null
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(image, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height).data
}

export function compileBackdrop(
  ctx: CanvasRenderingContext2D,
  tile: ImageData,
  maps: SvgMaps,
  filter: SVGFilterElement,
  dispersion: number,
  saturation: number,
  density: number,
  pad: number,
) {
  const { width, height, data: out } = tile
  const bend = readMap(ctx, maps.displacementHref, width, height)
  const light = maps.lightHref ? readMap(ctx, maps.lightHref, width, height) : null
  const shade = maps.shadeHref ? readMap(ctx, maps.shadeHref, width, height) : null
  if (!bend || (maps.lightHref && !light) || (maps.shadeHref && !shade)) return null

  const scales = bendScales(maps.maxOffset, dispersion).map((scale) => scale * density)
  const taps = scales.length
  const stride = ctx.canvas.width
  const indices = new Int32Array(width * height * taps)
  // Read WebKit's parsed coefficients. The last bit can change the byte
  // produced by the arithmetic composite even for an unshaded pixel.
  const strength = (result: string) =>
    filter.querySelector<SVGFECompositeElement>(`feComposite[result="${result}"]`)?.k3.baseVal ?? 0
  const lightGain = strength('lit')
  const shadeGain = strength('shaded')
  const shadeBias = Math.fround(shadeGain * 255)
  const rim = new Uint16Array(width * height)
  const shades = new Uint8Array(256 * 256)
  for (let mask = 0; mask < 256; mask++) {
    const shadeValue = Math.fround(mask * shadeGain)
    for (let lit = 0; lit < 256; lit++) {
      const value = Math.fround(Math.fround(lit + shadeValue) - shadeBias)
      shades[mask * 256 + lit] = Math.max(0, value)
    }
  }
  // WebKit's saturation matrix uses coefficients with eight fractional bits.
  const red = (1 - saturation) * 0.213
  const green = (1 - saturation) * 0.715
  const blue = (1 - saturation) * 0.072
  const sr = Math.round(red * 256)
  const sg = Math.round(green * 256)
  const sb = Math.round(blue * 256)
  const rr = Math.round((red + saturation) * 256) - sr
  const gg = Math.round((green + saturation) * 256) - sg
  const bb = Math.round((blue + saturation) * 256) - sb
  // WebKit converts the two unpacked channels to sRGB bytes, then truncates
  // signed offsets *after* adding 0.5. There are only 256 possible inputs per axis.
  const horizontal = new Int32Array(256 * taps)
  const vertical = new Int32Array(256 * taps)
  for (let i = 0; i < 256; i++) {
    const dx = Math.round(Math.fround(i * GREY_254_SLOPE)) / 255 - 0.5
    const dy = Math.round(i * ALPHA_HALF_PACK_SLOPE + 255 * ALPHA_HALF_PACK_INTERCEPT) / 255 - 0.5
    for (let j = 0; j < taps; j++) {
      const scale = scales[j] ?? 0
      horizontal[i * taps + j] = Math.trunc(dx * scale + 0.5)
      vertical[i * taps + j] = Math.trunc(dy * scale + 0.5)
    }
  }
  let pos = 0
  let first = stride * ctx.canvas.height * 4
  let last = 0
  const rows = ctx.canvas.height
  for (let y = 0, n = 0; y < height; y++) {
    for (let x = 0; x < width; x++, n++) {
      const i = n * 4
      const dx = (bend[i] ?? 127) * taps
      const dy = (bend[i + 3] ?? 191) * taps
      for (let j = 0; j < taps; j++) {
        const u = x + pad + (horizontal[dx + j] ?? 0)
        const v = y + pad + (vertical[dy + j] ?? 0)
        if (u < 0 || u >= stride || v < 0 || v >= rows) return null
        const offset = (v * stride + u) * 4
        first = Math.min(first, offset)
        last = Math.max(last, offset)
        indices[pos++] = offset
      }
      const boost = Math.min(255, Math.trunc(Math.fround((light?.[i] ?? 0) * lightGain)))
      rim[n] = ((shade?.[i] ?? 255) << 8) | boost
      out[i + 3] = 255
    }
  }

  function project(source: Uint8ClampedArray) {
    let p = 0
    for (let i = 0, n = 0; i < out.length; i += 4, n++) {
      let r: number
      let g: number
      let b: number
      // All five taps are monotonic in scale. Equal endpoints imply that
      // each channel samples exactly the same pixel, including the inner taps.
      if (taps === 5 && indices[p] === indices[p + 4]) {
        const center = indices[p] ?? 0
        p += 5
        r = source[center] ?? 0
        g = source[center + 1] ?? 0
        b = source[center + 2] ?? 0
      } else if (taps === 5) {
        const a = indices[p++] ?? 0
        const j = indices[p++] ?? 0
        const k = indices[p++] ?? 0
        const l = indices[p++] ?? 0
        const m = indices[p++] ?? 0
        // feComposite truncates to a byte between the two tent blends.
        const outerRed = Math.trunc((2 * (source[m] ?? 0) + 3 * (source[l] ?? 0)) / 5)
        const outerGreen = ((source[j + 1] ?? 0) + (source[l + 1] ?? 0)) >> 1
        const outerBlue = Math.trunc((2 * (source[a + 2] ?? 0) + 3 * (source[j + 2] ?? 0)) / 5)
        r = Math.trunc((outerRed * 5 + (source[k] ?? 0)) / 6)
        g = Math.trunc((outerGreen + 2 * (source[k + 1] ?? 0)) / 3)
        b = Math.trunc((outerBlue * 5 + (source[k + 2] ?? 0)) / 6)
      } else {
        const red = indices[p++] ?? 0
        r = source[red] ?? 0
        g = source[(taps === 1 ? red : (indices[p++] ?? 0)) + 1] ?? 0
        b = source[(taps === 1 ? red : (indices[p++] ?? 0)) + 2] ?? 0
      }
      const value = rim[n] ?? 0
      const boost = value & 255
      const row = value & 0xff00
      r = shades[row + Math.min(255, r + boost)] ?? 0
      g = shades[row + Math.min(255, g + boost)] ?? 0
      b = shades[row + Math.min(255, b + boost)] ?? 0
      const luma = r * sr + g * sg + b * sb + 128
      out[i] = Math.floor((r * rr + luma) / 256)
      out[i + 1] = Math.floor((g * gg + luma) / 256)
      out[i + 2] = Math.floor((b * bb + luma) / 256)
    }
  }
  function opaque(base: Uint8ClampedArray) {
    for (let i = first + 3; i <= last + 3; i += 4) if (base[i] !== 255) return false
    return true
  }
  return { project, opaque }
}
