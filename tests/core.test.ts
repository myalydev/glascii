import { describe, expect, test } from 'bun:test'
import { buildLayerClipCss } from '../src/core/backdropGeometry.js'
import { ellipseDistance, roundedBoxDistance } from '../src/core/glassLensGeometry.js'
import {
  analyticalGlassLensSlicePlan,
  bakeGlassLensMaps,
  buildGlassClipShapeMarkup,
  computeBackdropImageRect,
  glassLensBackdrop,
  glassLensCornerExponent,
  glassLensFallbackBackdrop,
  glassLensFilterVariantMarkup,
  glassLensLightTravel,
  glassLensSafariBackdrop,
  glassLensSafariBevelBackdrop,
  glassLensSlicePieces,
  resolveCssCornerRadii,
  supportsGlassLensBackdrop,
} from '../src/core/index.js'
import { GLASS_PRESETS } from '../src/presets.js'

describe('geometry & corner radii', () => {
  test('resolveCssCornerRadii scales overlapping radii per CSS Backgrounds 3', () => {
    const pill = resolveCssCornerRadii(
      { topLeft: 999, topRight: 999, bottomRight: 999, bottomLeft: 999 },
      { width: 200, height: 48 },
    )
    expect(pill).toEqual({ topLeft: 24, topRight: 24, bottomRight: 24, bottomLeft: 24 })

    const sheet = resolveCssCornerRadii(
      { topLeft: 16, topRight: 16, bottomRight: 0, bottomLeft: 0 },
      { width: 320, height: 240 },
    )
    expect(sheet).toEqual({ topLeft: 16, topRight: 16, bottomRight: 0, bottomLeft: 0 })
  })

  test('corner exponents and light travel angles behave deterministically', () => {
    expect(glassLensCornerExponent(undefined)).toBe(2)
    expect(glassLensCornerExponent('round')).toBe(2)
    expect(glassLensCornerExponent('squircle')).toBe(4)
    expect(glassLensCornerExponent('bevel')).toBe(1)
    expect(glassLensLightTravel(0)).toBeCloseTo(Math.PI / 2, 6)
    expect(glassLensLightTravel(-90)).toBeCloseTo(0, 6)
  })
})

describe('optical field, 9-slice atlas, and SVG markup', () => {
  const baseInput = {
    width: 240,
    height: 120,
    corners: { topLeft: 24, topRight: 24, bottomRight: 24, bottomLeft: 24 },
    params: GLASS_PRESETS.prism.params,
    density: 1,
  }

  test('bakeGlassLensMaps produces Display-P3-safe maps with non-zero displacement & light', () => {
    const maps = bakeGlassLensMaps(baseInput)
    expect(maps.width).toBe(240)
    expect(maps.height).toBe(120)
    expect(maps.displacement.length).toBe(240 * 120 * 4)
    expect(maps.maxOffset).toBeGreaterThan(0)
    expect(maps.lightMax).toBeGreaterThan(0)
    // Verify Display-P3 grey+alpha packing: R === G === B on every texel.
    for (let i = 0; i < maps.displacement.length; i += 4) {
      expect(maps.displacement[i]).toBe(maps.displacement[i + 1])
      expect(maps.displacement[i]).toBe(maps.displacement[i + 2])
    }
    // Exterior corner spandrels past 4.5 px outside the rounded corner fade to neutral.
    expect(maps.displacement[0]).toBe(127)
    expect(maps.displacement[3]).toBe(191)
    expect(maps.light?.[0] ?? 0).toBe(0)
    expect(maps.shade?.[0] ?? 255).toBe(255)

    // Custom plus-lighter and plus-darker inner shadows also fade to neutral past 4.5 px.
    const shadowed = bakeGlassLensMaps({
      ...baseInput,
      innerShadows: [
        { mode: 'plus-lighter', amount: [0.4, 0.2, 0.1], offsetX: 0, offsetY: 0, blur: 4, spread: 0 },
        { mode: 'plus-darker', amount: [0.5, 0.5, 0.5], offsetX: 0, offsetY: 0, blur: 4, spread: 0 },
      ],
    })
    const hx = baseInput.width * 0.5
    const hy = baseInput.height * 0.5
    const exponent = glassLensCornerExponent('round')
    for (let y = 0; y < shadowed.height; y += 1) {
      for (let x = 0; x < shadowed.width; x += 1) {
        const d = roundedBoxDistance(x + 0.5 - hx, y + 0.5 - hy, hx, hy, baseInput.corners, exponent)
        if (d < 4.5) continue
        const o = (y * shadowed.width + x) * 4
        expect(shadowed.displacement[o]).toBe(127)
        expect(shadowed.displacement[o + 3]).toBe(191)
        expect(shadowed.light[o]).toBe(0)
        expect(shadowed.light[o + 1]).toBe(0)
        expect(shadowed.light[o + 2]).toBe(0)
        expect(shadowed.shade[o]).toBe(255)
        expect(shadowed.shade[o + 1]).toBe(255)
        expect(shadowed.shade[o + 2]).toBe(255)
      }
    }

    // Square ellipse: true resolves circular geometry even when input corners are 0.
    const squareZero = {
      width: 128,
      height: 128,
      corners: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 },
      params: GLASS_PRESETS.prism.params,
      density: 1,
      ellipse: true,
    }
    const squareCircle = {
      ...squareZero,
      corners: { topLeft: 64, topRight: 64, bottomRight: 64, bottomLeft: 64 },
      ellipse: false,
    }
    expect(bakeGlassLensMaps(squareZero)).toEqual(bakeGlassLensMaps(squareCircle))
    expect(analyticalGlassLensSlicePlan(squareZero)).toBeNull()
    expect(ellipseDistance(0, 0, 64, 64)).toBe(-64)
  })

  test('analyticalGlassLensSlicePlan shrinks wide lenses into compact 9-slice atlases', () => {
    const wide = {
      width: 600,
      height: 360,
      corners: { topLeft: 24, topRight: 24, bottomRight: 24, bottomLeft: 24 },
      params: GLASS_PRESETS.clear.params,
      density: 1,
    }
    const plan = analyticalGlassLensSlicePlan(wide)
    expect(plan).not.toBeNull()
    if (!plan) return
    expect(plan.axes.xs.length).toBeLessThan(wide.width)
    expect(plan.axes.ys.length).toBeLessThan(wide.height)
    const pieces = glassLensSlicePieces({ x: 0, y: 0, width: 800, height: 420 }, plan.slices)
    expect(pieces.length).toBe(9)
  })

  test('glassLensFilterVariantMarkup emits 5-tap spectral tent dispersion and motion tiers', () => {
    const svgInput = {
      id: 'test-lens',
      x: 0,
      y: 0,
      width: 240,
      height: 120,
      displacementHref: 'blob:disp',
      lightHref: 'blob:light',
      shadeHref: 'blob:shade',
      maxOffset: 24,
      lightMax: 0.9,
      shadeMax: 0.25,
      dispersion: 0.95,
      frost: 0,
    }
    const full = glassLensFilterVariantMarkup(svgInput, 'full')
    expect(full).toContain('id="test-lens"')
    expect(full).toContain('result="t4"') // 5-tap spectral tent
    expect(full).toContain('result="lit"')
    expect(full).toContain('result="shaded"')

    const precise = glassLensFilterVariantMarkup({ ...svgInput, preserveGradients: true }, 'full')
    expect(full).toContain('result="m4"')
    expect(precise).not.toContain('result="m4"')
    expect(precise).toContain('result="bentGreen"')
    expect(precise.split('<feDisplacementMap ').length - 1).toBe(5)
    expect(precise).toContain('in="SourceGraphic" in2="bend"')
    expect(precise).not.toContain('data-glascii-img')

    const lensTier = glassLensFilterVariantMarkup(svgInput, 'lens')
    expect(lensTier).not.toContain('result="t4"')
    expect(lensTier).toContain('result="lit"')

    const refractionTier = glassLensFilterVariantMarkup(svgInput, 'refraction')
    expect(refractionTier).not.toContain('result="lit"')

    const frostTier = glassLensFilterVariantMarkup(svgInput, 'frost')
    expect(frostTier).toContain('<feOffset in="SourceGraphic"/>')
  })

  test('backdrop-filter CSS helpers produce valid filter chains', () => {
    expect(glassLensBackdrop('f1', GLASS_PRESETS.prism.params, 1)).toBe('url(#f1)')
    expect(glassLensBackdrop('f1', GLASS_PRESETS.frost.params, 1.1)).toContain('blur(')
    expect(glassLensBackdrop('f1', GLASS_PRESETS.frost.params, 1.1)).toContain('url(#f1)')
    expect(glassLensBackdrop('f1', GLASS_PRESETS.frost.params, 1.1)).toContain('saturate(1.1)')
    expect(glassLensFallbackBackdrop(GLASS_PRESETS.frost.params, 1)).toContain('blur(')
    expect(glassLensSafariBackdrop(GLASS_PRESETS.prism.params, 1)).toBe('none')
    expect(glassLensSafariBackdrop(GLASS_PRESETS.frost.params, 1)).toContain('blur(')
    expect(glassLensSafariBevelBackdrop(GLASS_PRESETS.prism.params, 1)).toContain('contrast(')
  })

  test('backdrop geometry and SVG clip shape builders handle rounded and asymmetric boxes', () => {
    const rect = computeBackdropImageRect({
      plateLeft: 0,
      plateTop: 0,
      plateWidth: 800,
      plateHeight: 400,
      naturalWidth: 1600,
      naturalHeight: 800,
      objectFit: 'cover',
      objectPosition: '50% 50%',
      lensLeft: 100,
      lensTop: 50,
      lensWidth: 200,
      lensHeight: 100,
      viewWidth: 200,
      viewHeight: 100,
    })
    expect(rect).toEqual({ x: -100, y: -50, width: 800, height: 400 })

    expect(
      buildGlassClipShapeMarkup(
        100,
        100,
        { topLeft: 20, topRight: 20, bottomRight: 20, bottomLeft: 20 },
        false,
      ),
    ).toContain('<rect ')
    expect(
      buildGlassClipShapeMarkup(
        100,
        100,
        { topLeft: 20, topRight: 20, bottomRight: 0, bottomLeft: 0 },
        false,
      ),
    ).toContain('<path ')
    expect(
      buildGlassClipShapeMarkup(
        100,
        100,
        { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 },
        true,
      ),
    ).toContain('<ellipse ')
    const uniform = { topLeft: 24, topRight: 24, bottomRight: 24, bottomLeft: 24 }
    expect(buildGlassClipShapeMarkup(100, 80, uniform, false, 'bevel')).toContain('L100 24')
    expect(buildGlassClipShapeMarkup(100, 80, uniform, false, 'squircle')).toContain('<path ')
    expect(buildLayerClipCss(100, 80, uniform, false, 'round')).toBe(
      'inset(0 round 24px 24px 24px 24px)',
    )
    expect(buildLayerClipCss(100, 80, uniform, false, 'bevel')).toContain("path('M24 0H76L100 24")
    expect(buildLayerClipCss(100, 80, uniform, false, 'squircle')).toContain("path('M24 0H76L")
  })

  test('supportsGlassLensBackdrop distinguishes desktop Chromium from Safari, Firefox, and iOS', () => {
    expect(
      supportsGlassLensBackdrop(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      ),
    ).toBe(true)
    expect(
      supportsGlassLensBackdrop(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      ),
    ).toBe(false)
    expect(
      supportsGlassLensBackdrop(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/134.0.0.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe(false)
    expect(
      supportsGlassLensBackdrop(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:136.0) Gecko/20100101 Firefox/136.0',
      ),
    ).toBe(false)

    // Firefox 151 exposes DocumentPictureInPicture on window; it must not trip Blink detection.
    const prevWindow = globalThis.window
    const prevNavigator = globalThis.navigator
    try {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { DocumentPictureInPicture: function DocumentPictureInPicture() {} },
      })
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:151.0) Gecko/20100101 Firefox/151.0',
        },
      })
      expect(supportsGlassLensBackdrop()).toBe(false)
    } finally {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWindow })
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator })
    }
  })
})
