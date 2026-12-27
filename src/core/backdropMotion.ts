import type { BackdropImageRect } from './backdropGeometry.js'
import { blendForeground, compileBackdrop } from './backdropRaster.js'
import type { SvgMaps } from './hostBakes.js'
import { supportsGlassLensBackdrop } from './glassLensMapCache.js'

export const MOTION_SETTLE_MS = 85

export function isWebKitBackdrop(element: HTMLElement) {
  const ua = element.ownerDocument.defaultView?.navigator?.userAgent
  return !!ua?.includes('AppleWebKit') && !supportsGlassLensBackdrop(ua)
}

const PLAIN_TEXT = /^[ -~]+$/

// Only project a plain, single-line run whose glyph layout we can reproduce.
// Keep arbitrary SVG, nested spans, shaping, masks and animation in the native filter.
function resolveText(ctx: CanvasRenderingContext2D, scene: SVGGElement, view: Window) {
  const text = scene.querySelector('text')
  if (
    !text ||
    text !== scene.firstElementChild ||
    scene.childElementCount !== 1 ||
    text.childElementCount ||
    !('letterSpacing' in ctx)
  )
    return null
  const content = text.textContent ?? ''
  const x = Number(text.getAttribute('x'))
  const y = Number(text.getAttribute('y'))
  const length = Number(text.getAttribute('textLength'))
  if (
    !PLAIN_TEXT.test(content) ||
    !Number.isFinite(x + y + length) ||
    !(length > 0) ||
    text.getAttribute('lengthAdjust') !== 'spacingAndGlyphs' ||
    // WebKit can report a computed transform of "none" for an SVG transform attribute.
    scene.hasAttribute('transform') ||
    text.hasAttribute('transform') ||
    text.hasAttribute('baseline-shift') ||
    text.hasAttribute('alignment-baseline') ||
    text.hasAttribute('rotate') ||
    text.hasAttribute('dx') ||
    text.hasAttribute('dy')
  )
    return null
  const cs = view.getComputedStyle(text)
  const kerning = cs.fontKerning
  const alignment = cs.getPropertyValue('alignment-baseline')
  if (
    cs.textAnchor !== 'start' ||
    cs.direction !== 'ltr' ||
    cs.writingMode !== 'horizontal-tb' ||
    cs.dominantBaseline !== 'auto' ||
    cs.getPropertyValue('baseline-shift') !== 'baseline' ||
    (alignment !== 'auto' && alignment !== 'baseline') ||
    (kerning !== 'auto' && kerning !== 'normal' && kerning !== 'none') ||
    // Bound per-glyph layout queries on older WebKit.
    (!('fontKerning' in ctx) &&
      (kerning !== 'auto' || content.length > 128 || text.getNumberOfChars() !== content.length)) ||
    cs.fontVariant !== 'normal' ||
    cs.fontVariationSettings !== 'normal' ||
    cs.textShadow !== 'none' ||
    cs.stroke !== 'none' ||
    cs.fillOpacity !== '1' ||
    !cs.fill.startsWith('rgb(') ||
    cs.textTransform !== 'none' ||
    cs.textDecorationLine !== 'none' ||
    cs.wordSpacing !== '0px' ||
    cs.whiteSpace !== 'pre'
  )
    return null
  for (const style of [cs, view.getComputedStyle(scene)]) {
    if (
      style.opacity !== '1' ||
      style.transform !== 'none' ||
      style.translate !== 'none' ||
      style.rotate !== 'none' ||
      style.scale !== 'none' ||
      style.filter !== 'none' ||
      style.maskImage !== 'none' ||
      style.clipPath !== 'none' ||
      style.visibility !== 'visible' ||
      style.display === 'none' ||
      style.mixBlendMode !== 'normal'
    )
      return null
  }
  return { text, content, x, y, length, cs, kerning } as const
}

type MotionText = NonNullable<ReturnType<typeof resolveText>>

// Older WebKit exposes the unscaled SVG advances but has no Canvas kerning
// switch. Its SVG renderer spaces tracked text one glyph at a time.
function paintTrackedText(
  ctx: CanvasRenderingContext2D,
  run: MotionText,
  spacing: number,
  density: number,
) {
  const { text, content, x, y, length } = run
  const width = text.getComputedTextLength() + spacing * (content.length - 1)
  if (!(width > 0)) return false
  const scale = length / width
  // This Canvas implementation rounds fractional baselines up and origins
  // down. Choose the nearest device pixel in the final, stretched space.
  const snap = (value: number) => Math.round(value * density) / density
  ctx.translate(0, snap(y))
  ctx.scale(scale, 1)
  if (spacing === 0) {
    ctx.fillText(content, snap(x) / scale, 0)
  } else {
    for (let i = 0; i < content.length; i++) {
      const offset = text.getStartPositionOfChar(i).x - x
      ctx.fillText(content.charAt(i), snap(x + offset * scale) / scale, 0)
    }
  }
  return true
}

function paintText(ctx: CanvasRenderingContext2D, run: MotionText, density: number) {
  const { content, x, y, length, cs, kerning } = run
  const smoothing = cs.getPropertyValue('-webkit-font-smoothing')
  if (smoothing) ctx.canvas.style.setProperty('-webkit-font-smoothing', smoothing)
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  ctx.fillStyle = cs.fill
  const spacing = cs.letterSpacing === 'normal' ? 0 : Number.parseFloat(cs.letterSpacing)
  if (!('fontKerning' in ctx)) return paintTrackedText(ctx, run, spacing, density)
  // With letter spacing WebKit positions SVG glyphs individually, even
  // when font-kerning is explicitly normal.
  ctx.fontKerning = spacing ? 'none' : kerning
  ctx.letterSpacing = `${spacing}px`
  // SVG textLength excludes the trailing letter spacing that Canvas measures.
  const width = ctx.measureText(content).width - spacing
  if (!(width > 0)) return false
  ctx.translate(x, y)
  ctx.scale(length / width, 1)
  ctx.fillText(content, 0, 0)
  return true
}

interface MotionInput {
  layer: HTMLElement
  plate: HTMLImageElement
  overlay: SVGImageElement | null
  scene: SVGGElement | null
  maps: SvgMaps
  width: number
  height: number
  dispersion: number
  saturation: number
}

const LINEAR = 'srgb-linear' as PredefinedColorSpace

function foregroundContext(canvas: HTMLCanvasElement) {
  try {
    const ctx = canvas.getContext('2d', { colorSpace: LINEAR, willReadFrequently: true })
    if (ctx) return ctx
  } catch {
    // Safari can reject the colorSpace option before creating a context.
  }
  return canvas.getContext('2d', { willReadFrequently: true })
}

function makeRenderer(input: MotionInput, view: Window) {
  const { layer, maps, plate, overlay, scene } = input
  const doc = layer.ownerDocument
  const density = view.devicePixelRatio
  const width = input.width * density
  const height = input.height * density
  const pad = Math.ceil(maps.maxOffset + 2) * density
  const group = layer.querySelector<SVGGElement>('g[filter]')
  const filter = layer.querySelector('filter')
  // Bound the per-lens working set without reducing resolution.
  if (
    !group ||
    !filter ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    !Number.isInteger(pad) ||
    (width + 2 * pad) * (height + 2 * pad) > 1_000_000 ||
    maps.slices ||
    maps.shadowShade ||
    maps.displacementYHref
  )
    return null
  const source = doc.createElement('canvas')
  const output = doc.createElement('canvas')
  source.width = width + 2 * pad
  source.height = height + 2 * pad
  output.width = width
  output.height = height
  // WebKit's frequent-read path uses a different sampling kernel when
  // a 2x displacement image is projected onto a 3x screen.
  const ctx = source.getContext('2d')
  const dst = output.getContext('2d')
  if (!ctx || !dst) return null
  // SourceGraphic is rasterized in linear light before the sRGB composite.
  // Keep it separate from the photo, which enters the filter via feImage.
  const foreground = overlay || scene ? doc.createElement('canvas') : null
  if (foreground) {
    foreground.width = source.width
    foreground.height = source.height
    foreground.style.cssText = 'display:none!important'
  }
  const fg = foreground && foregroundContext(foreground)
  if (foreground && !fg) return null
  const linear = fg?.getContextAttributes?.().colorSpace === LINEAR
  // Quantize to premultiplied sRGB *before* blending, like feComposite.
  const converted = linear
    ? doc.createElement('canvas').getContext('2d', { willReadFrequently: true })
    : null
  if (converted) {
    converted.canvas.width = source.width
    converted.canvas.height = source.height
  }
  if (linear && !converted) return null
  const tile = dst.createImageData(width, height)
  const field = compileBackdrop(
    ctx,
    tile,
    maps,
    filter,
    input.dispersion,
    input.saturation,
    density,
    pad,
  )
  if (!field) return null
  output.style.cssText =
    'position:absolute;inset:0;z-index:-1;width:100%;height:100%;max-width:none;max-height:none;pointer-events:none'
  output.setAttribute('aria-hidden', 'true')
  output.style.clipPath = group.parentElement?.getAttribute('clip-path') ?? ''
  // WebKit before Canvas fontKerning truncates the feImage destination
  // rectangle to device pixels, including negative offsets into the photo.
  const imageUnit =
    'fontKerning' in ctx
      ? (value: number) => value
      : (value: number) => Math.trunc(value * density) / density
  return {
    draw(bg: BackdropImageRect, front: BackdropImageRect | null, preview = false) {
      if (density !== view.devicePixelRatio || (overlay && !front)) return false
      // Unsupported scenes must not pay for a full photo readback on every frame.
      const run = scene && fg && resolveText(fg, scene, view)
      if (scene && !run) return false
      ctx.resetTransform()
      ctx.clearRect(0, 0, source.width, source.height)
      ctx.setTransform(density, 0, 0, density, pad, pad)
      ctx.drawImage(
        plate,
        imageUnit(bg.x),
        imageUnit(bg.y),
        imageUnit(bg.width),
        imageUnit(bg.height),
      )
      // Check the actual image before blending anything over it. WebKit can
      // round alpha to 254 when an overlay lands on a fractional device pixel.
      let base = ctx.getImageData(0, 0, source.width, source.height).data
      if (!field.opaque(base)) return false
      if (fg && foreground) {
        fg.resetTransform()
        fg.clearRect(0, 0, source.width, source.height)
        if (overlay && front) {
          // WebKit can convert the entire overlay to linear light for a vertical
          // move. Crop first only on the device grid. Resampling a fractional
          // edge in sRGB would change its coverage.
          if (
            converted &&
            Number.isInteger(front.x * density) &&
            Number.isInteger(front.y * density) &&
            Number.isInteger(front.width * density) &&
            Number.isInteger(front.height * density)
          ) {
            converted.clearRect(0, 0, source.width, source.height)
            converted.setTransform(density, 0, 0, density, pad, pad)
            converted.drawImage(overlay, front.x, front.y, front.width, front.height)
            converted.resetTransform()
            fg.drawImage(converted.canvas, 0, 0)
          } else {
            fg.setTransform(density, 0, 0, density, pad, pad)
            fg.drawImage(overlay, front.x, front.y, front.width, front.height)
          }
        }
        if (run) {
          fg.setTransform(density, 0, 0, density, pad, pad)
          // WebKit consults the document's font smoothing only on connected canvases.
          layer.append(foreground)
          try {
            if (!paintText(fg, run, density)) return false
          } finally {
            foreground.remove()
          }
        }
        if (converted) {
          const pixels = fg.getImageData(0, 0, source.width, source.height, { colorSpace: 'srgb' })
          converted.putImageData(pixels, 0, 0)
          ctx.resetTransform()
          ctx.drawImage(converted.canvas, 0, 0)
          base = ctx.getImageData(0, 0, source.width, source.height).data
        } else {
          blendForeground(base, fg.getImageData(0, 0, source.width, source.height).data)
        }
      }
      field.project(base)
      dst.putImageData(tile, 0, 0)
      if (!preview && !output.parentNode) {
        layer.append(output)
        // Preserve live geometry, the original tint and the CSS corner clip.
        group.style.opacity = '0'
        group.style.filter = 'none'
      }
      return true
    },
    hide() {
      if (!output.parentNode) return
      output.remove()
      group.style.removeProperty('filter')
      group.style.removeProperty('opacity')
    },
    release() {
      if (converted) converted.canvas.width = 0
      if (foreground) foreground.width = 0
      source.width = output.width = 0
    },
  }
}

// Keep at most one speculative projection per document. Active drags are independent.
const reserved = new WeakSet<Document>()

export function createBackdropMotion(input: MotionInput) {
  const view = input.layer.ownerDocument.defaultView
  if (!view) return null
  let renderer: ReturnType<typeof makeRenderer> = null
  const doc = input.layer.ownerDocument
  let timer: number | undefined
  let prepared = false
  let moving = false
  let unavailable = false
  let density = view.devicePixelRatio

  function stop() {
    view?.clearTimeout(timer)
    if (prepared) reserved.delete(doc)
    prepared = false
    moving = false
    renderer?.hide()
    renderer?.release()
    renderer = null
  }
  function settle() {
    moving = false
    if (prepared) renderer?.hide()
    else stop()
  }
  return {
    stop,
    prepare(bg: BackdropImageRect, front: BackdropImageRect | null) {
      if (unavailable || renderer || reserved.has(doc)) return
      reserved.add(doc)
      prepared = true
      // Keep map compilation and the first full-resolution readback in separate
      // turns after SVG paint. A real move always cancels any outstanding work.
      timer = view.setTimeout(() => {
        const rect = input.layer.getBoundingClientRect()
        if (
          rect.bottom <= 0 ||
          rect.right <= 0 ||
          rect.top >= view.innerHeight ||
          rect.left >= view.innerWidth
        )
          return stop()
        try {
          renderer = makeRenderer(input, view)
          if (!renderer) return stop()
          timer = view.setTimeout(() => {
            try {
              if (!renderer?.draw(bg, front, true)) stop()
            } catch {
              stop()
            }
          }, 50)
        } catch {
          stop()
        }
      }, 120)
    },
    draw(bg: BackdropImageRect, front: BackdropImageRect | null, moved: boolean) {
      if (density !== view.devicePixelRatio) {
        stop()
        density = view.devicePixelRatio
        unavailable = false
      }
      // Repeated scroll coordinates can still carry new text. Refresh the
      // active frame without extending the time until SVG returns.
      if (unavailable || (!moved && !moving)) return
      if (moved) view.clearTimeout(timer)
      // An uncovered margin can feed transparent pixels to the filter.
      const margin = Math.ceil(input.maps.maxOffset + 2)
      if (
        bg.x > -margin ||
        bg.y > -margin ||
        bg.x + bg.width < input.width + margin ||
        bg.y + bg.height < input.height + margin
      ) {
        stop()
        return
      }
      try {
        renderer ??= makeRenderer(input, view)
        if (renderer) {
          // Transparency and the current text run can change on the next frame.
          // Keep the compiled maps but show SVG until the scene is drawable again.
          if (!renderer.draw(bg, front)) renderer.hide()
          if (moved) {
            moving = true
            timer = view.setTimeout(settle, MOTION_SETTLE_MS)
          }
          return
        }
      } catch {
        // Tainted images, blocked readback or a lost context must leave SVG live.
      }
      unavailable = true
      stop()
    },
  }
}
