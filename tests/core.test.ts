import { describe, expect, test } from 'bun:test'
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
