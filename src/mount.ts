import type { CornerRadii } from './core/cornerRadii.js'
import type {
  GlassLensBackdropOverlay,
  GlassLensBackdropScene,
} from './core/glassLensBackdropHost.js'
import { createGlassLensBaker, type GlassLensBaker } from './core/glassLensBakeQueue.js'
import {
  supportsGlassLensBackdrop,
  type GlassLensFilterVariant,
} from './core/glassLensFilterHost.js'
import type { GlassLensCornerShape, GlassLensOrientation } from './core/glassLensGeometry.js'
import type { GlassLensMapUrls } from './core/glassLensMapCache.js'
import type { GlassLensInnerShadow } from './core/glassLensShadowBake.js'
import type { GlassLensMotionTier } from './core/glassLensSvg.js'
import type { GlassParams } from './params.js'
import type { GlassPreset } from './presets.js'
import { nextResourceId } from './core/lensRoot.js'
import { whenNearViewport } from './core/visibility.js'

import { mountRenderer } from './mount/renderer.js'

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
  readonly backdrop?: HTMLImageElement | null | undefined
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
    mounted = mountRenderer(
      element,
      opts,
      renderer,
      opts.id ?? defaultId,
      autoBake,
      opts.baker ?? getSharedGlassLensBaker(),
    )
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
    refresh: () => (disposed ? Promise.resolve(false) : (mounted ?? start(false)).refresh()),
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
