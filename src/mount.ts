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

import { lensRoot, nextResourceId } from './core/lensRoot.js'
import { opticalKey } from './core/mapKey.js'
import { canStretchAtlas } from './core/pieces.js'
import { watchSize, whenNearViewport } from './core/visibility.js'

const WHITESPACE_RE = /\s+/

export type GlassRadius = number | CornerRadii
export type GlassLensRendererMode = 'auto' | 'svg' | 'safari' | 'backdrop'
export type ActiveGlassRenderer = 'svg' | 'backdrop' | 'safari'

export interface MountGlassLensOptions extends Partial<GlassParams> {
  /** Wait until the element is within 256 CSS pixels of the viewport before first use. */
  readonly lazy?: boolean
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
  /** Reuse analytical atlas maps on compatible SVG and image-backed resizes. */
  readonly sliceMaps?: boolean
  /** Report an automatic bake failure. Explicit refresh() also exposes failures to its caller. */
  readonly onBakeError?: (error: unknown) => void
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
  /** Temporary interaction tier for SVG or CSS overlay resizing (`'lens' | 'refraction' | 'frost' | null`). */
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
  /** Select a gesture tier. Null restores full quality and settles any deferred overlay resize. */
  setMotion(tier: GlassLensMotionTier | null): void
  /** Synchronize inline-SVG backdrop coordinates after movement or scroll (Safari/Firefox). */
  syncBackdrop(): void
  /** Cleanly detach all SVG filters, overlays, observers, and inline style overrides. */
  dispose(): void
}

let sharedBaker: GlassLensBaker | null = null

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

interface RenderState {
  width: number
  height: number
  key: string
}

function sameBox(a: RenderState | null, b: { width: number; height: number }): boolean {
  return a?.width === b.width && a.height === b.height
}

function resolveRenderer(opts: MountGlassLensOptions): ActiveGlassRenderer {
  if (opts.renderer && opts.renderer !== 'auto') return opts.renderer
  if (supportsGlassLensBackdrop()) return 'svg'
  return opts.backdrop || opts.backdropScene ? 'backdrop' : 'safari'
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
  let opts = { ...initialOptions }
  let renderer = resolveRenderer(opts)
  const defaultId = `glascii-lens-${nextResourceId()}`
  let disposed = false
  let mounted: GlassLensHandle | null = null
  let stopWaiting: (() => void) | null = null

  function start(autoBake = true): GlassLensHandle {
    stopWaiting?.()
    stopWaiting = null
    mounted = mountRenderer(element, opts, renderer, opts.id ?? defaultId, autoBake)
    return mounted
  }

  if (opts.lazy) stopWaiting = whenNearViewport(element, () => start())
  if (!stopWaiting) start()

  return {
    get id() {
      return opts.id ?? defaultId
    },
    get renderer() {
      return renderer
    },
    update(next) {
      if (disposed) return
      const previous = opts
      opts = { ...opts, ...next }
      const nextRenderer =
        previous.renderer === opts.renderer &&
        Boolean(previous.backdrop || previous.backdropScene) ===
          Boolean(opts.backdrop || opts.backdropScene)
          ? renderer
          : resolveRenderer(opts)
      if (!mounted) {
        renderer = nextRenderer
        if (!opts.lazy) start()
        return
      }
      if (
        renderer !== nextRenderer ||
        previous.id !== opts.id ||
        previous.baker !== opts.baker ||
        previous.mapUrls !== opts.mapUrls ||
        previous.sliceMaps !== opts.sliceMaps ||
        (renderer === 'svg' && previous.variants?.join() !== opts.variants?.join())
      ) {
        mounted.dispose()
        renderer = nextRenderer
        start()
      } else {
        mounted.update(opts)
      }
    },
    setMotion(tier) {
      if (disposed) return
      opts.motion = tier
      mounted?.setMotion(tier)
    },
    refresh: () => disposed ? Promise.resolve(false) : (mounted ?? start(false)).refresh(),
    syncBackdrop: () => mounted?.syncBackdrop(),
    dispose() {
      if (disposed) return
      disposed = true
      stopWaiting?.()
      stopWaiting = null
      mounted?.dispose()
      mounted = null
    },
  }
}

function mountRenderer(
  element: HTMLElement,
  opts: MountGlassLensOptions,
  renderer: ActiveGlassRenderer,
  id: string,
  autoBake: boolean,
): GlassLensHandle {
  const baker = opts.baker ?? getSharedGlassLensBaker()
  const mapUrls = opts.mapUrls ?? 'object'
  const sliceMaps = opts.sliceMaps === true

  const filter =
    renderer === 'svg'
      ? new GlassLensFilter(id, {
          root: lensRoot(element),
          baker,
          mapUrls,
          sliceMaps,
          ...(opts.variants ? { variants: opts.variants } : {}),
        })
      : null
  const liveStretch = filter && sliceMaps ? createGlassLensLiveStretch() : null

  const backdropHost =
    renderer === 'backdrop'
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

  const safari = renderer === 'safari' ? new GlassLensSafariOverlay(id, { baker, mapUrls }) : null

  const svgHost = filter ?? backdropHost
  const host = svgHost ?? safari

  function setMotion(tier: GlassLensMotionTier | null) {
    svgHost?.setMotion(tier)
    if (filter) liveStretch?.syncActive(filter)
  }

  if (opts.motion) setMotion(opts.motion)

  const savedBackdrop: [string, string] = [
    element.style.getPropertyValue('backdrop-filter'),
    element.style.getPropertyPriority('backdrop-filter'),
  ]
  const savedWebkitBackdrop: [string, string] = [
    element.style.getPropertyValue('-webkit-backdrop-filter'),
    element.style.getPropertyPriority('-webkit-backdrop-filter'),
  ]
  // Remember author styles before the overlay or our own tint can affect a computed read.
  const style = element.style
  const view = element.ownerDocument.defaultView
  const initialStyle = view?.getComputedStyle(element)
  let originalColor = style.getPropertyValue('background-color')
  let originalPriority = style.getPropertyPriority('background-color')
  let authorColor = initialStyle?.backgroundColor || style.backgroundColor
  let authorImage = initialStyle?.backgroundImage || style.backgroundImage
  let written: string | null = null
  let lastTint: string | null = null

  const restoreTint = () => {
    if (written !== null && style.getPropertyValue('background-color') === written) {
      restoreInlineProp(element, 'background-color', originalColor, originalPriority)
    }
    written = lastTint = null
  }

  let lastClass = element.className
  let lastImage = style.backgroundImage
  function syncTint(force: boolean): void {
    const current = style.getPropertyValue('background-color')
    const changed = current !== (written ?? originalColor)
    if (changed || force || lastClass !== element.className || lastImage !== style.backgroundImage) {
      // Uncover class-based paint before reading it. Never undo a newer author write.
      if (changed) {
        originalColor = current
        originalPriority = style.getPropertyPriority('background-color')
      } else if (written !== null) {
        restoreTint()
      }
      lastClass = element.className
      lastImage = style.backgroundImage
      const computed = view?.getComputedStyle(element)
      authorColor = computed?.backgroundColor || style.backgroundColor
      authorImage = computed?.backgroundImage || style.backgroundImage
      written = lastTint = null
    }
    const hasColor = !isTransparentCssColor(authorColor)
    const preset =
      !hasColor && (!authorImage || authorImage === 'none') && isGlassPreset(opts.preset)
        ? GLASS_PRESETS[opts.preset].tint
        : null
    const tint = opts.tint === undefined ? preset : opts.tint
    if (backdropHost) {
      // Own transparency here so the same restoration contract covers all renderers.
      if (written === null) {
        style.setProperty('background-color', 'transparent')
        written = style.getPropertyValue('background-color')
      }
      backdropHost.attach(element, tint ?? (hasColor ? authorColor : null))
    } else if (tint !== lastTint) {
      if (tint === null) restoreTint()
      else {
        style.setProperty('background-color', tint)
        written = style.getPropertyValue('background-color')
        lastTint = tint
      }
    }
  }

  let disposed = false
  let needsMeasurement = false
  let installed: RenderState | null = null
  let pending: RenderState | null = null
  let backdropCss = ''
  const readSaturation = () =>
    opts.saturation !== undefined && Number.isFinite(opts.saturation)
      ? Math.max(0, opts.saturation)
      : 1

  function measureBox() {
    const w = element.offsetWidth
    const h = element.offsetHeight
    const rect = w && h ? null : element.getBoundingClientRect()
    const width = w || Math.round(rect?.width ?? 0)
    const height = h || Math.round(rect?.height ?? 0)
    return width > 0 && height > 0
      ? { width: Math.max(2, width), height: Math.max(2, height) }
      : null
  }

  function cancelPending() {
    if (!pending) return
    pending = null
    host?.cancelPendingUpdate()
  }

  async function bake(force = false, box = measureBox()): Promise<boolean> {
    if (!host || disposed) return false
    needsMeasurement = !box
    if (!box) {
      cancelPending()
      return false
    }
    const { width, height } = box
    const params = resolveGlassParams(opts)
    const saturation = readSaturation()
    const density =
      opts.density && Number.isFinite(opts.density) && opts.density > 0
        ? opts.density
        : defaultDensity(element)
    const corners = readElementCorners(element, width, height, opts.radius)
    const input: GlassLensFilterInput = {
      lens: params,
      width,
      height,
      corners,
      density,
      cornerShape: opts.cornerShape,
      ellipse: opts.ellipse,
      orientation: opts.orientation,
      innerShadows: safari ? undefined : opts.innerShadows,
    }

    syncTint(force)
    safari?.attach(element, params, saturation, opts.orientation)
    backdropHost?.setSaturation(saturation)
    if (filter) {
      const css = installed
        ? glassLensBackdrop(id, params, saturation)
        : glassLensFallbackBackdrop(params, saturation)
      if (css !== backdropCss) {
        setBackdropCss(element, css)
        backdropCss = css
      }
    }

    // Filter-only edits neither invalidate maps nor compete with a pending bake.
    const key = opticalKey(input, params, Boolean(safari))
    const target = { width, height, key }
    if (!force && pending?.key === key && sameBox(pending, target)) return false
    cancelPending()
    if (!force && installed?.key === key) {
      const reuse =
        sameBox(installed, target) ||
        (!opts.ellipse &&
          canStretchAtlas(svgHost?.getSlices() ?? null, width, height, density) &&
          (filter
            ? liveStretch?.stretchTo(filter, width, height)
            : backdropHost?.stretchTo(width, height, corners)))
      if (reuse) {
        svgHost?.setOptics(params, width, height)
        installed = target
        return true
      }
    }

    pending = target
    const optionsAtStart = opts
    try {
      if (!(await host.update(input)) || disposed || pending !== target) return false
      installed = target
      const latest = opts === optionsAtStart ? params : resolveGlassParams(opts)
      if (latest !== params) svgHost?.setOptics(latest, width, height)
      if (filter) {
        liveStretch?.reset()
        backdropCss = glassLensBackdrop(id, latest, readSaturation())
        setBackdropCss(element, backdropCss)
      }
      return true
    } catch (error) {
      if (disposed || pending !== target) return false
      throw error
    } finally {
      if (pending === target) pending = null
    }
  }

  function requestBake(box = measureBox()) {
    void bake(false, box).catch((error: unknown) => {
      if (disposed) return
      if (opts.onBakeError) opts.onBakeError(error)
      else console.error('glass lens: update failed', error)
    })
  }

  const stopWatching = watchSize(element, () => {
    if (disposed) return
    const box = measureBox()
    if (!needsMeasurement && box && sameBox(pending ?? installed, box)) {
      backdropHost?.syncBackdrop()
      return
    }
    // During an explicit gesture the CSS overlay follows the box at 100% size.
    // Keep its last complete maps until release instead of racing the encoder.
    if (!needsMeasurement && safari && opts.motion && box && installed && !pending) return
    requestBake(box)
  })

  if (autoBake) requestBake()

  return {
    id,
    renderer,
    update(next) {
      if (disposed) return
      const previous = opts
      opts = next
      if (previous.motion !== opts.motion) setMotion(opts.motion ?? null)
      if (backdropHost) {
        backdropHost.setBackdrop(opts.backdrop ?? null)
        backdropHost.setOverlay(opts.backdropOverlay ?? null)
        backdropHost.setScene(opts.backdropScene ?? null)
      }
      requestBake()
    },
    refresh() {
      return disposed ? Promise.resolve(false) : bake(true)
    },
    setMotion(tier) {
      setMotion(tier)
      if (safari && !tier) requestBake()
    },
    syncBackdrop() {
      if (disposed) return
      backdropHost?.syncBackdrop()
    },
    dispose() {
      if (disposed) return
      disposed = true
      pending = null
      stopWatching?.()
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
      restoreTint()
    },
  }
}
