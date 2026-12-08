import { describe, expect, test } from 'bun:test'
import {
  GLASS_DEFAULTS,
  GLASS_PARAM_KEYS,
  normalizeGlassAngle,
  normalizeGlassParams,
  parseGlassParams,
} from '../src/params.js'
import { GLASS_PRESETS, isGlassPreset, resolveGlassParams } from '../src/presets.js'

describe('params', () => {
  test('normalizeGlassAngle wraps finite angles into (-180, 180]', () => {
    expect(normalizeGlassAngle(0)).toBe(0)
    expect(normalizeGlassAngle(-45)).toBe(-45)
    expect(normalizeGlassAngle(180)).toBe(180)
    expect(normalizeGlassAngle(-180)).toBe(180)
    expect(normalizeGlassAngle(540)).toBe(180)
    expect(normalizeGlassAngle(-270)).toBe(90)
    expect(normalizeGlassAngle(Number.NaN)).toBe(GLASS_DEFAULTS.lightAngle)
    expect(normalizeGlassAngle(Number.POSITIVE_INFINITY)).toBe(GLASS_DEFAULTS.lightAngle)
  })

  test('normalizeGlassParams clamps out-of-range and non-finite inputs', () => {
    const clamped = normalizeGlassParams({
      refraction: 5,
      depth: -10,
      dispersion: -1,
      frost: 999,
      splay: Number.NaN,
      lightIntensity: 2,
      lightAngle: 315,
    })

    expect(clamped).toEqual({
      refraction: 1,
      depth: 1,
      dispersion: 0,
      frost: 100,
      splay: GLASS_DEFAULTS.splay,
      lightIntensity: 1,
      lightAngle: -45,
    })
  })

  test('parseGlassParams rejects non-objects and sanitizes partial records', () => {
    expect(parseGlassParams(null)).toBeNull()
    expect(parseGlassParams([])).toBeNull()
    expect(parseGlassParams('glass')).toBeNull()
    expect(parseGlassParams(42)).toBeNull()

    const parsed = parseGlassParams({
      refraction: 0.9,
      depth: 'not-a-number',
      frost: 12,
      dispersion: Number.POSITIVE_INFINITY,
    })

    expect(parsed).toEqual({
      ...GLASS_DEFAULTS,
      refraction: 0.9,
      frost: 12,
    })
  })

  test('GLASS_PARAM_KEYS matches GLASS_DEFAULTS keys', () => {
    expect<readonly string[]>([...GLASS_PARAM_KEYS].sort()).toEqual(Object.keys(GLASS_DEFAULTS).sort())
  })
})

describe('presets', () => {
  test('isGlassPreset validates preset names', () => {
    expect(isGlassPreset('clear')).toBe(true)
    expect(isGlassPreset('prism')).toBe(true)
    expect(isGlassPreset('frost')).toBe(true)
    expect(isGlassPreset('unknown')).toBe(false)
    expect(isGlassPreset(undefined)).toBe(false)
  })

  test('resolveGlassParams layers explicit overrides on top of presets', () => {
    expect(resolveGlassParams()).toEqual(GLASS_DEFAULTS)
    expect(resolveGlassParams({ preset: 'prism' })).toEqual(GLASS_PRESETS.prism.params)

    const customized = resolveGlassParams({ preset: 'prism', frost: 6, depth: 18 })
    expect(customized).toEqual({
      ...GLASS_PRESETS.prism.params,
      frost: 6,
      depth: 18,
    })
  })

  test('all built-in presets keep splay at 0 so 9-slice atlases stay eligible', () => {
    expect(GLASS_PRESETS.clear.params.splay).toBe(0)
    expect(GLASS_PRESETS.prism.params.splay).toBe(0)
    expect(GLASS_PRESETS.frost.params.splay).toBe(0)
  })
})
