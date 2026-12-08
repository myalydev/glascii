'use client'

export {
  Glass,
  type GlassElementTag,
  type GlassOwnProps,
  type GlassProps,
} from './react.js'

export {
  disposeSharedGlassLensBaker,
  getSharedGlassLensBaker,
  mountGlassLens,
  type ActiveGlassRenderer,
  type GlassLensHandle,
  type GlassLensRendererMode,
  type GlassRadius,
  type MountGlassLensOptions,
} from './mount.js'

export {
  GLASS_PRESETS,
  isGlassPreset,
  resolveGlassParams,
  type GlassPreset,
  type GlassPresetSpec,
} from './presets.js'

export {
  GLASS_ANGLE_RANGE,
  GLASS_BEVEL_PX,
  GLASS_DEFAULTS,
  GLASS_DISPERSION_TO_ABERRATION,
  GLASS_FROST_SIGMA_PER_UNIT,
  GLASS_PARAM_KEYS,
  GLASS_PARAM_RANGES,
  normalizeGlassAngle,
  normalizeGlassParams,
  parseGlassParams,
  type GlassParamKey,
  type GlassParams,
  type GlassRangeSpec,
} from './params.js'
