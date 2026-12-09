export {
  disposeSharedGlassLensBaker,
  getSharedGlassLensBaker,
  mountGlassLens,
  type ActiveGlassRenderer,
  type GlassLensHandle,
  type GlassLensRendererMode,
  type GlassRadius,
  type MountGlassLensOptions,
} from '../mount.js'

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
} from '../params.js'

export {
  GLASS_PRESETS,
  isGlassPreset,
  resolveGlassParams,
  type GlassPreset,
  type GlassPresetSpec,
} from '../presets.js'

export {
  resolveCssCornerRadii,
  type CornerBox,
  type CornerRadii,
} from './cornerRadii.js'

export {
  GlassLensBackdropHost,
  buildGlassClipShapeMarkup,
  computeBackdropImageRect,
  computeOverlayImageRect,
  type BackdropImageRect,
  type BackdropRectInput,
  type GlassLensBackdropOptions,
  type GlassLensBackdropOverlay,
  type GlassLensBackdropScene,
} from './glassLensBackdropHost.js'

export {
  bakeGlassLensImages,
  bakeGlassLensImagesOnPage,
  bakeGlassLensSafariImages,
  bakeGlassLensSafariImagesOnPage,
  serveGlassLensBakes,
  type GlassLensBakeServiceScope,
  type GlassLensBakedImages,
  type GlassLensSafariBakedImages,
} from './glassLensBake.js'

export type {
  GlassLensBakeRequest,
  GlassLensBakeResponse,
} from './glassLensBakeProtocol.js'

export {
  createGlassLensBaker,
  type GlassLensBakeWorkerLike,
  type GlassLensBaker,
} from './glassLensBakeQueue.js'

export {
  bakeGlassLensMaps,
  bakeGlassLensMapsRaw,
  bakeGlassLensMapsRawCooperatively,
  type GlassLensFieldInput,
  type GlassLensMaps,
  type GlassLensSampleAxes,
} from './glassLensField.js'

export {
  GlassLensFilter,
  supportsGlassLensBackdrop,
  type GlassLensFilterInput,
  type GlassLensFilterOptions,
  type GlassLensFilterVariant,
} from './glassLensFilterHost.js'

export {
  glassLensCornerExponent,
  glassLensLightTravel,
  type GlassLensCornerExponent,
  type GlassLensCornerShape,
  type GlassLensCorners,
  type GlassLensOrientation,
} from './glassLensGeometry.js'

export {
  createGlassLensLiveStretch,
  glassLensNeedsSlicePromotion,
  type GlassLensLiveStretch,
  type GlassLensSliceableHost,
} from './glassLensLiveStretch.js'

export {
  acquireGlassLensMap,
  resolveSupportedGlassCornerShape,
  type GlassLensMapLease,
  type GlassLensMapUrls,
} from './glassLensMapCache.js'

export {
  GlassLensSafariOverlay,
  type GlassLensSafariOptions,
} from './glassLensSafariHost.js'

export type { GlassLensInnerShadow } from './glassLensShadowBake.js'

export {
  analyticalGlassLensSlicePlan,
  glassLensSlicePieces,
  glassLensSlicedImage,
  sliceGlassLensMaps,
  type GlassLensSlicePiece,
  type GlassLensSliceRun,
  type GlassLensSlices,
} from './glassLensSlices.js'

export {
  glassLensBackdrop,
  glassLensFallbackBackdrop,
  glassLensFilterVariantMarkup,
  glassLensFilterVariants,
  glassLensSafariBackdrop,
  glassLensSafariBevelBackdrop,
  type GlassLensMotionTier,
} from './glassLensSvg.js'
