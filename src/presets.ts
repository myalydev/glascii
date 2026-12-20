import { GLASS_DEFAULTS, normalizeGlassParams, type GlassParams } from './params.js'

export type GlassPreset = 'clear' | 'prism' | 'frost'

export interface GlassPresetSpec {
  readonly params: Readonly<GlassParams>
  readonly tint: string
}

/** Built-in optical material presets matching the glascii playground. */
export const GLASS_PRESETS: Readonly<Record<GlassPreset, GlassPresetSpec>> = Object.freeze({
  clear: Object.freeze({
    params: Object.freeze(
      normalizeGlassParams({
        ...GLASS_DEFAULTS,
        refraction: 0.85,
        depth: 22,
        dispersion: 0.4,
        frost: 1,
        splay: 0,
        lightAngle: -45,
        lightIntensity: 0.88,
      }),
    ),
    tint: 'rgba(255, 255, 255, 0.05)',
  }),
  prism: Object.freeze({
    params: Object.freeze(
      normalizeGlassParams({
        refraction: 1,
        depth: 30,
        dispersion: 0.95,
        frost: 0,
        splay: 0,
        lightAngle: -42,
        lightIntensity: 0.95,
      }),
    ),
    tint: 'rgba(255, 255, 255, 0.03)',
  }),
  frost: Object.freeze({
    params: Object.freeze(
      normalizeGlassParams({
        refraction: 0.72,
        depth: 22,
        dispersion: 0.3,
        frost: 14,
        splay: 0,
        lightAngle: -45,
        lightIntensity: 0.76,
      }),
    ),
    tint: 'rgba(255, 255, 255, 0.16)',
  }),
})

export function isGlassPreset(value: unknown): value is GlassPreset {
  return value === 'clear' || value === 'prism' || value === 'frost'
}

/** Resolve optical parameters by layering explicit overrides onto an optional preset. */
export function resolveGlassParams(
  options?: {
    readonly [K in keyof GlassParams]?: GlassParams[K] | undefined
  } & { readonly preset?: GlassPreset | undefined },
): GlassParams {
  const base = options?.preset && isGlassPreset(options.preset)
    ? GLASS_PRESETS[options.preset].params
    : GLASS_DEFAULTS
  if (!options) return { ...base }
  const merged: Partial<GlassParams> = { ...base }
  if (options.lightAngle !== undefined) merged.lightAngle = options.lightAngle
  if (options.lightIntensity !== undefined) merged.lightIntensity = options.lightIntensity
  if (options.refraction !== undefined) merged.refraction = options.refraction
  if (options.depth !== undefined) merged.depth = options.depth
  if (options.dispersion !== undefined) merged.dispersion = options.dispersion
  if (options.frost !== undefined) merged.frost = options.frost
  if (options.splay !== undefined) merged.splay = options.splay
  return normalizeGlassParams(merged)
}
