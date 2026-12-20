/**
 * Optical parameter model for refractive Liquid Glass lenses.
 */
export interface GlassParams {
  /** Light direction in degrees: (-180, 180], 0 = top, clockwise. */
  lightAngle: number
  /** Rim highlight intensity in [0, 1]. */
  lightIntensity: number
  /** Rim refraction strength in [0, 1]. */
  refraction: number
  /** Refracting rim band width in px, [1, 100]. */
  depth: number
  /** Chromatic dispersion strength in [0, 1]. Maps to aberration as `dispersion * 0.2`. */
  dispersion: number
  /** Backdrop frost strength in [0, 100]. Maps to Gaussian σ via `GLASS_FROST_SIGMA_PER_UNIT`. */
  frost: number
  /** Edge-normal radial splay blend in [0, 1]. */
  splay: number
}

export type GlassParamKey = keyof GlassParams

export const GLASS_PARAM_KEYS: readonly GlassParamKey[] = [
  'lightAngle',
  'lightIntensity',
  'refraction',
  'depth',
  'dispersion',
  'frost',
  'splay',
]

/** Gaussian σ in CSS px per frost unit. */
export const GLASS_FROST_SIGMA_PER_UNIT = 0.42

/** Dispersion → chromatic aberration scale factor. */
export const GLASS_DISPERSION_TO_ABERRATION = 0.2

/** Fixed optical rim bevel width in px. */
export const GLASS_BEVEL_PX = 1

export const GLASS_DEFAULTS: Readonly<GlassParams> = Object.freeze({
  lightAngle: -45,
  lightIntensity: 0.8,
  refraction: 0.8,
  depth: 20,
  dispersion: 0.5,
  frost: 4,
  splay: 0,
})

export interface GlassRangeSpec {
  key: Exclude<GlassParamKey, 'lightAngle'>
  min: number
  max: number
}

export const GLASS_PARAM_RANGES: readonly GlassRangeSpec[] = [
  { key: 'lightIntensity', min: 0, max: 1 },
  { key: 'refraction', min: 0, max: 1 },
  { key: 'depth', min: 1, max: 100 },
  { key: 'dispersion', min: 0, max: 1 },
  { key: 'frost', min: 0, max: 100 },
  { key: 'splay', min: 0, max: 1 },
]

export const GLASS_ANGLE_RANGE = Object.freeze({ min: -180, max: 180 })

const ANGLE_PRECISION = 1e9

/** Wrap any finite angle in degrees into (-180, 180]. */
export function normalizeGlassAngle(degrees: number): number {
  if (!Number.isFinite(degrees)) return GLASS_DEFAULTS.lightAngle
  // Avoid cancellation when the number of turns exceeds integer precision.
  if (Math.abs(degrees) > Number.MAX_SAFE_INTEGER - 360) degrees %= 360
  const turns = Math.floor((degrees + 180) / 360)
  const wrapped =
    turns === 0
      ? degrees
      : Math.round((degrees - turns * 360) * ANGLE_PRECISION) / ANGLE_PRECISION
  return wrapped <= -180 ? 180 : wrapped
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

/** Clamp every optical lens parameter into its valid range and wrap `lightAngle`. */
export function normalizeGlassParams(params: {
  readonly [K in keyof GlassParams]?: GlassParams[K] | undefined
}): GlassParams {
  const next: GlassParams = { ...GLASS_DEFAULTS }
  for (const spec of GLASS_PARAM_RANGES) {
    const value = params[spec.key]
    if (value !== undefined) {
      next[spec.key] = clamp(value, spec.min, spec.max, GLASS_DEFAULTS[spec.key])
    }
  }
  if (params.lightAngle !== undefined) {
    next.lightAngle = normalizeGlassAngle(params.lightAngle)
  }
  return next
}

/** Parse an arbitrary record into a normalized `GlassParams`, or null if not an object. */
export function parseGlassParams(value: unknown): GlassParams | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const partial: Partial<GlassParams> = {}
  for (const key of GLASS_PARAM_KEYS) {
    const field = record[key]
    if (typeof field === 'number' && Number.isFinite(field)) {
      partial[key] = field
    }
  }
  return normalizeGlassParams(partial)
}
