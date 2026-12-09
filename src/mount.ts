import { resolveCssCornerRadii, type CornerRadii } from './core/cornerRadii.js'
import {
  GlassLensBackdropHost,
  type GlassLensBackdropOverlay,
  type GlassLensBackdropScene,
} from './core/glassLensBackdropHost.js'
import { createGlassLensBaker, type GlassLensBaker } from './core/glassLensBakeQueue.js'
import {
  GlassLensFilter,
  supportsGlassLensBackdrop,
  type GlassLensFilterInput,
  type GlassLensFilterVariant,
} from './core/glassLensFilterHost.js'
import type {
  GlassLensCornerShape,
  GlassLensCorners,
  GlassLensOrientation,
} from './core/glassLensGeometry.js'
import { createGlassLensLiveStretch } from './core/glassLensLiveStretch.js'
import type { GlassLensMapUrls } from './core/glassLensMapCache.js'
import { GlassLensSafariOverlay } from './core/glassLensSafariHost.js'
import type { GlassLensInnerShadow } from './core/glassLensShadowBake.js'
import {
  glassLensBackdrop,
  glassLensFallbackBackdrop,
  type GlassLensMotionTier,
} from './core/glassLensSvg.js'
import type { GlassParams } from './params.js'
import { GLASS_PRESETS, isGlassPreset, resolveGlassParams, type GlassPreset } from './presets.js'

const WHITESPACE_RE = /\s+/

export type GlassRadius = number | CornerRadii
export type GlassLensRendererMode = 'auto' | 'svg' | 'safari' | 'backdrop'
export type ActiveGlassRenderer = 'svg' | 'backdrop' | 'safari'

export interface MountGlassLensOptions extends Partial<GlassParams> {
  /** Base optical preset ('clear' | 'prism' | 'frost'). Explicit optical props override it. */
  readonly preset?: GlassPreset
  /** Explicit corner radius in px (or per-corner radii). Omit to read computed CSS border-radius. */
  readonly radius?: GlassRadius
  /** Superellipse corner exponent keyword ('round' | 'squircle' | 'bevel'). */
  readonly cornerShape?: GlassLensCornerShape
  /** Use an inscribed ellipse SDF (ideal for circular icon buttons and pills). */
  readonly ellipse?: boolean
  /** Local rotation / mirroring orientation for specular light alignment. */
  readonly orientation?: GlassLensOrientation
  /** Enable analytical 9-slice atlas maps for zero-rebake live resizing in Chromium, Safari & Firefox. */
  readonly sliceMaps?: boolean
  /** CSS backdrop saturation multiplier (default 1). */
  readonly saturation?: number
  /** Optional surface tint color. Pass `null` to disable automatic preset tinting. */
  readonly tint?: string | null
  /** Live `<img>` backdrop element for inline-SVG refraction in Safari & Firefox. */
  readonly backdrop?: HTMLImageElement | null
  /** Optional overlay image composited inside the Safari/Firefox inline-SVG backdrop. */
  readonly backdropOverlay?: GlassLensBackdropOverlay | null
  /** Optional procedural SVG scene for Safari/Firefox inline-SVG refraction. */
  readonly backdropScene?: GlassLensBackdropScene | null
  /** Optional inner shadow layers baked into Chromium SVG filter shade maps. */
  readonly innerShadows?: readonly GlassLensInnerShadow[]
  /** Active Chromium motion degradation tier (`'lens' | 'refraction' | 'frost' | null`). */
  readonly motion?: GlassLensMotionTier | null
  /** Mounted SVG filter variants in Chromium (defaults to all 4 tiers). */
  readonly variants?: readonly GlassLensFilterVariant[]
  /** Override device pixel ratio density (defaults to `Math.min(2, window.devicePixelRatio || 1)`). */
  readonly density?: number
  /** Force a specific rendering path (defaults to `'auto'`). */
  readonly renderer?: GlassLensRendererMode
  /** Map URL strategy for baked PNG blobs (defaults to `'object'`). */
  readonly mapUrls?: GlassLensMapUrls
  /** Custom SVG filter ID prefix (auto-generated when omitted). */
  readonly id?: string
  /** Shared custom `GlassLensBaker` (e.g. backed by a Web Worker via `serveGlassLensBakes`). */
  readonly baker?: GlassLensBaker
}

export interface GlassLensHandle {
  /** Unique filter identifier used for this lens instance. */
  readonly id: string
  /** Active renderer selected for the current browser and options. */
  readonly renderer: ActiveGlassRenderer
  /** Merge updated optical, geometry, or runtime options and rebake only when needed. */
  update(next: Partial<MountGlassLensOptions>): void
  /** Force an immediate measurement and bake pass. */
  refresh(): Promise<boolean>
  /** Switch Chromium motion degradation tier instantaneously without rebaking. */
  setMotion(tier: GlassLensMotionTier | null): void
  /** Synchronize inline-SVG backdrop coordinates after movement or scroll (Safari/Firefox). */
  syncBackdrop(): void
  /** Cleanly detach all SVG filters, overlays, observers, and inline style overrides. */
  dispose(): void
}

let sharedBaker: GlassLensBaker | null = null
let nextLensId = 1

/** Return the lazy singleton `GlassLensBaker` shared across `mountGlassLens` calls. */
export function getSharedGlassLensBaker(): GlassLensBaker {
  if (!sharedBaker) {
    sharedBaker = createGlassLensBaker()
  }
  return sharedBaker
}

/** Dispose and clear the default shared baker (useful in tests or SPA teardown). */
export function disposeSharedGlassLensBaker(): void {
  if (!sharedBaker) return
  sharedBaker.dispose()
  sharedBaker = null
}

function defaultDensity(element: HTMLElement): number {
  const dpr = element.ownerDocument.defaultView?.devicePixelRatio ?? 1
  return Math.min(2, Math.max(1, Number.isFinite(dpr) && dpr > 0 ? dpr : 1))
}

function parseCssCornerToken(raw: string, width: number, height: number): number {
  const token = raw.trim().split(WHITESPACE_RE)[0]
  if (!token) return 0
  if (token.endsWith('%')) {
    const pct = Number.parseFloat(token)
    return Number.isFinite(pct) && pct > 0 ? (pct / 100) * Math.min(width, height) : 0
  }
  const px = Number.parseFloat(token)
  return Number.isFinite(px) && px > 0 ? px : 0
}

function readElementCorners(
  element: HTMLElement,
  width: number,
  height: number,
  explicit?: GlassRadius,
): GlassLensCorners {
  if (typeof explicit === 'number') {
    const r = Number.isFinite(explicit) && explicit > 0 ? explicit : 0
    return resolveCssCornerRadii(
      { topLeft: r, topRight: r, bottomRight: r, bottomLeft: r },
      { width, height },
    )
  }
  if (explicit) {
    return resolveCssCornerRadii(explicit, { width, height })
  }
  const view = element.ownerDocument.defaultView
  const computed = view?.getComputedStyle(element)
  if (!computed) {
    return { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 }
  }
  return resolveCssCornerRadii(
    {
      topLeft: parseCssCornerToken(computed.borderTopLeftRadius, width, height),
      topRight: parseCssCornerToken(computed.borderTopRightRadius, width, height),
      bottomRight: parseCssCornerToken(computed.borderBottomRightRadius, width, height),
      bottomLeft: parseCssCornerToken(computed.borderBottomLeftRadius, width, height),
    },
    { width, height },
  )
}

function isTransparentCssColor(value: string | null | undefined): boolean {
  if (!value) return true
  const trimmed = value.trim().toLowerCase()
  return (
    trimmed === '' ||
    trimmed === 'none' ||
    trimmed === 'transparent' ||
    trimmed === 'rgba(0, 0, 0, 0)' ||
    trimmed === 'rgb(0 0 0 / 0)'
  )
}

function setBackdropCss(element: HTMLElement, css: string): void {
  element.style.setProperty('backdrop-filter', css)
  element.style.setProperty('-webkit-backdrop-filter', css)
}

function restoreInlineProp(
  element: HTMLElement,
  prop: string,
  value: string,
  priority: string,
): void {
  if (value) element.style.setProperty(prop, value, priority)
  else element.style.removeProperty(prop)
}

function cornersEqual(a: GlassLensCorners | null, b: GlassLensCorners): boolean {
  return (
    a !== null &&
    Math.abs(a.topLeft - b.topLeft) < 0.25 &&
    Math.abs(a.topRight - b.topRight) < 0.25 &&
    Math.abs(a.bottomRight - b.bottomRight) < 0.25 &&
    Math.abs(a.bottomLeft - b.bottomLeft) < 0.25
  )
}

function paramsNeedMapRebake(
  prev: GlassParams | null,
  next: GlassParams,
  renderer: ActiveGlassRenderer,
): boolean {
  if (!prev) return true
  if (
    prev.refraction !== next.refraction ||
    prev.depth !== next.depth ||
    prev.lightAngle !== next.lightAngle ||
    prev.lightIntensity !== next.lightIntensity ||
    prev.splay !== next.splay
  ) {
    return true
  }
  if (renderer === 'svg') return prev.dispersion !== next.dispersion
  if (renderer === 'safari') return prev.dispersion !== next.dispersion
  return prev.dispersion !== next.dispersion || prev.frost !== next.frost
}

/**
 * Mount a refractive Liquid Glass lens onto any DOM element.
 *
 * Automatically selects:
 * - Chromium: native `backdrop-filter: url(#filter)` SVG optical refraction + 5-tap dispersion
 * - Safari & Firefox (with `backdrop` / `backdropScene`): inline-SVG refraction over the backdrop
 * - Safari & Firefox (general DOM): zero-child-DOM masked curved bevels + specular rim + live frost
 */
export function mountGlassLens(
  element: HTMLElement,
  initialOptions: MountGlassLensOptions = {},
): GlassLensHandle {
  let opts: MountGlassLensOptions = { ...initialOptions }
  const id = opts.id ?? `glascii-lens-${nextLensId++}`
  const baker = opts.baker ?? getSharedGlassLensBaker()
  const mapUrls: GlassLensMapUrls = opts.mapUrls ?? 'object'
  const sliceMaps = opts.sliceMaps === true

  const mode = opts.renderer ?? 'auto'
  const useSvg = mode === 'svg' || (mode === 'auto' && supportsGlassLensBackdrop())
  const hasBackdropTarget = Boolean(opts.backdrop || opts.backdropScene)
  const renderer: ActiveGlassRenderer = useSvg
    ? 'svg'
    : mode === 'backdrop' || (mode === 'auto' && hasBackdropTarget)
      ? 'backdrop'
      : 'safari'

  const filter = renderer === 'svg'
    ? new GlassLensFilter(id, {
        baker,
        mapUrls,
        sliceMaps,
        ...(opts.variants ? { variants: opts.variants } : {}),
      })
    : null
  const liveStretch = filter && sliceMaps ? createGlassLensLiveStretch() : null

  const backdropHost = renderer === 'backdrop'
    ? new GlassLensBackdropHost(id, {
        baker,
        mapUrls,
        sliceMaps,
        backdrop: opts.backdrop ?? null,
        overlay: opts.backdropOverlay ?? null,
        scene: opts.backdropScene ?? null,
        tint: opts.tint ?? null,
      })
    : null

  const safari = renderer === 'safari'
    ? new GlassLensSafariOverlay(id, { baker, mapUrls })
    : null

  if (filter && opts.motion !== undefined) {
    filter.setMotion(opts.motion)
  }

  const savedBackdrop: [string, string] = [
    element.style.getPropertyValue('backdrop-filter'),
    element.style.getPropertyPriority('backdrop-filter'),
  ]
  const savedWebkitBackdrop: [string, string] = [
    element.style.getPropertyValue('-webkit-backdrop-filter'),
    element.style.getPropertyPriority('-webkit-backdrop-filter'),
  ]
  const savedBackground: [string, string] = [
    element.style.getPropertyValue('background'),
    element.style.getPropertyPriority('background'),
  ]
  let appliedBackgroundTint = false

  const resolveTint = (): string | null => {
    if (opts.tint !== undefined) return opts.tint
    if (opts.preset && isGlassPreset(opts.preset)) {
      const view = element.ownerDocument.defaultView
      const computed = view?.getComputedStyle(element)
      const hasAuthorBg =
        !isTransparentCssColor(element.style.backgroundColor) ||
        Boolean(element.style.backgroundImage) ||
        (computed !== undefined &&
          (!isTransparentCssColor(computed.backgroundColor) ||
            (computed.backgroundImage !== '' && computed.backgroundImage !== 'none')))
      if (!hasAuthorBg) return GLASS_PRESETS[opts.preset].tint
    }
    return null
  }

  const syncTint = () => {
    const nextTint = resolveTint()
    if (backdropHost) {
      backdropHost.setTint(nextTint)
      return
    }
    if (nextTint !== null) {
      element.style.background = nextTint
      appliedBackgroundTint = true
    } else if (appliedBackgroundTint) {
      restoreInlineProp(element, 'background', savedBackground[0], savedBackground[1])
      appliedBackgroundTint = false
    }
  }

  let disposed = false
  let hasBaked = false
  let bakeSeq = 0
  let lastWidth = 0
  let lastHeight = 0
  let lastCorners: GlassLensCorners | null = null
  let lastParams: GlassParams | null = null
  let lastSaturation = opts.saturation ?? 1
  let lastEllipse = opts.ellipse === true
  let lastCornerShape = opts.cornerShape
  let lastDensity = 0

  const measureBox = (): { readonly width: number; readonly height: number } | null => {
    const rect = element.getBoundingClientRect()
    const rawW = element.offsetWidth || rect.width
    const rawH = element.offsetHeight || rect.height
    if (rawW <= 0 || rawH <= 0) return null
    return {
      width: Math.max(2, Math.round(rawW)),
      height: Math.max(2, Math.round(rawH)),
    }
  }

  const bake = async (force = false): Promise<boolean> => {
    if (disposed) return false
    const box = measureBox()
    if (!box) return false

    const params = resolveGlassParams(opts)
    const saturation =
      typeof opts.saturation === 'number' && Number.isFinite(opts.saturation) ? opts.saturation : 1
    const density =
      typeof opts.density === 'number' && Number.isFinite(opts.density) && opts.density > 0
        ? opts.density
        : defaultDensity(element)
    const corners = readElementCorners(element, box.width, box.height, opts.radius)
    const ellipse = opts.ellipse === true
    const cornerShape = opts.cornerShape

    const sizeChanged =
      Math.abs(box.width - lastWidth) > 0.5 || Math.abs(box.height - lastHeight) > 0.5
    const geometryChanged =
      sizeChanged ||
      !cornersEqual(lastCorners, corners) ||
      ellipse !== lastEllipse ||
      cornerShape !== lastCornerShape ||
      Math.abs(density - lastDensity) > 0.01

    syncTint()

    // Fast path: Chromium frost/saturation updates need zero SVG map rebake.
    if (
      !force &&
      hasBaked &&
      filter &&
      !geometryChanged &&
      !paramsNeedMapRebake(lastParams, params, 'svg')
    ) {
      if (lastParams?.frost !== params.frost || lastSaturation !== saturation) {
        setBackdropCss(element, glassLensBackdrop(id, params, saturation))
      }
      lastParams = params
      lastSaturation = saturation
      return true
    }

    // Fast path: Safari frost/saturation updates only refresh CSS backdrop-filter rules.
    if (
      !force &&
      hasBaked &&
      safari &&
      !geometryChanged &&
      !paramsNeedMapRebake(lastParams, params, 'safari')
    ) {
      safari.attach(element, params, saturation, opts.orientation)
      lastParams = params
      lastSaturation = saturation
      return true
    }

    // Fast path: 9-slice live stretch during resize in Chromium without rebaking maps.
    if (
      !force &&
      hasBaked &&
      filter &&
      liveStretch &&
      sizeChanged &&
      cornersEqual(lastCorners, corners) &&
      ellipse === lastEllipse &&
      cornerShape === lastCornerShape &&
      Math.abs(density - lastDensity) <= 0.01 &&
      !paramsNeedMapRebake(lastParams, params, 'svg')
    ) {
      const slices = filter.getSlices()
      if (slices?.columns && slices.rows) {
        liveStretch.stretchTo(filter, box.width, box.height)
        lastWidth = box.width
        lastHeight = box.height
        if (lastParams?.frost !== params.frost || lastSaturation !== saturation) {
          setBackdropCss(element, glassLensBackdrop(id, params, saturation))
        }
        lastParams = params
        lastSaturation = saturation
        return true
      }
    }

    // Fast path: 9-slice live stretch during resize in Safari/Firefox inline-SVG backdrop mode.
    if (
      !force &&
      hasBaked &&
      backdropHost &&
      sliceMaps &&
      sizeChanged &&
      cornersEqual(lastCorners, corners) &&
      ellipse === lastEllipse &&
      cornerShape === lastCornerShape &&
      Math.abs(density - lastDensity) <= 0.01 &&
      !paramsNeedMapRebake(lastParams, params, 'backdrop')
    ) {
      const slices = backdropHost.getSlices()
      if (slices?.columns && slices.rows) {
        backdropHost.stretchTo(box.width, box.height, corners)
        lastWidth = box.width
        lastHeight = box.height
        lastParams = params
        lastSaturation = saturation
        return true
      }
    }

    const seq = ++bakeSeq
    lastWidth = box.width
    lastHeight = box.height
    lastCorners = corners
    lastParams = params
    lastSaturation = saturation
    lastEllipse = ellipse
    lastCornerShape = cornerShape
    lastDensity = density

    const input: GlassLensFilterInput = {
      lens: params,
      width: box.width,
      height: box.height,
      corners,
      ...(cornerShape ? { cornerShape } : {}),
      ...(ellipse ? { ellipse: true } : {}),
      ...(opts.orientation ? { orientation: opts.orientation } : {}),
      ...(opts.innerShadows && opts.innerShadows.length > 0
        ? { innerShadows: opts.innerShadows }
        : {}),
      density,
    }

    if (filter) {
      if (!hasBaked) {
        setBackdropCss(element, glassLensFallbackBackdrop(params, saturation))
      }
      if (!(await filter.update(input)) || disposed || seq !== bakeSeq) return false
      hasBaked = true
      liveStretch?.reset()
      const liveParams = resolveGlassParams(opts)
      const liveSat =
        typeof opts.saturation === 'number' && Number.isFinite(opts.saturation)
          ? opts.saturation
          : 1
      setBackdropCss(element, glassLensBackdrop(id, liveParams, liveSat))
      return true
    }

    if (backdropHost) {
      backdropHost.attach(element, resolveTint())
      if (hasBaked && sizeChanged) backdropHost.stretchTo(box.width, box.height, corners)
      if (!(await backdropHost.update(input)) || disposed || seq !== bakeSeq) return false
      hasBaked = true
      backdropHost.syncBackdrop()
      return true
    }

    if (safari) {
      safari.attach(element, params, saturation, opts.orientation)
      if (!(await safari.update(input)) || disposed || seq !== bakeSeq) return false
      hasBaked = true
      return true
    }

    return false
  }

  let resizeObserver: ResizeObserver | null = null
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      if (disposed) return
      const box = measureBox()
      if (!box) return
      if (
        bakeSeq > 0 &&
        Math.abs(box.width - lastWidth) <= 0.5 &&
        Math.abs(box.height - lastHeight) <= 0.5
      ) {
        backdropHost?.syncBackdrop()
        return
      }
      void bake(false)
    })
    resizeObserver.observe(element)
  }

  void bake(false)

  return {
    id,
    renderer,
    update(next) {
      if (disposed) return
      opts = { ...opts, ...next }
      if (filter && next.motion !== undefined) {
        filter.setMotion(next.motion)
        liveStretch?.syncActive(filter)
      }
      if (backdropHost) {
        if ('backdrop' in next) backdropHost.setBackdrop(next.backdrop ?? null)
        if ('backdropOverlay' in next) backdropHost.setOverlay(next.backdropOverlay ?? null)
        if ('backdropScene' in next) backdropHost.setScene(next.backdropScene ?? null)
      }
      void bake(false)
    },
    refresh() {
      return bake(true)
    },
    setMotion(tier) {
      if (disposed) return
      opts = { ...opts, motion: tier }
      if (filter) {
        filter.setMotion(tier)
        liveStretch?.syncActive(filter)
      }
    },
    syncBackdrop() {
      if (disposed) return
      backdropHost?.syncBackdrop()
    },
    dispose() {
      if (disposed) return
      disposed = true
      bakeSeq += 1
      resizeObserver?.disconnect()
      resizeObserver = null
      if (filter) {
        filter.dispose()
        restoreInlineProp(element, 'backdrop-filter', savedBackdrop[0], savedBackdrop[1])
        restoreInlineProp(
          element,
          '-webkit-backdrop-filter',
          savedWebkitBackdrop[0],
          savedWebkitBackdrop[1],
        )
      }
      if (backdropHost) {
        backdropHost.dispose()
      }
      if (safari) {
        safari.dispose()
      }
      if (appliedBackgroundTint) {
        restoreInlineProp(element, 'background', savedBackground[0], savedBackground[1])
        appliedBackgroundTint = false
      }
    },
  }
}
