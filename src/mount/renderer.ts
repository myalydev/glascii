import { GlassLensBackdropHost } from '../core/glassLensBackdropHost.js'
import type { GlassLensBaker } from '../core/glassLensBakeQueue.js'
import { GlassLensFilter } from '../core/glassLensFilterHost.js'
import { createGlassLensLiveStretch } from '../core/glassLensLiveStretch.js'
import { GlassLensSafariOverlay } from '../core/glassLensSafariHost.js'
import {
  glassLensBackdrop,
  glassLensFallbackBackdrop,
  type GlassLensMotionTier,
} from '../core/glassLensSvg.js'
import { resolveGlassParams } from '../presets.js'
import type { GlassParams } from '../params.js'
import { lensRoot } from '../core/lensRoot.js'
import { opticalKey } from '../core/mapKey.js'
import { canStretchAtlas } from '../core/pieces.js'
import { watchSize } from '../core/visibility.js'
import type { ActiveGlassRenderer, GlassLensHandle, MountGlassLensOptions } from '../mount.js'

import { createSurfaceStyles, measureBox, measureInput } from './element.js'

interface RenderState {
  width: number
  height: number
  key: string
}

function sameBox(a: RenderState | null, b: { width: number; height: number }): boolean {
  return a?.width === b.width && a.height === b.height
}

export function mountRenderer(
  element: HTMLElement,
  opts: MountGlassLensOptions,
  renderer: ActiveGlassRenderer,
  id: string,
  autoBake: boolean,
  baker: GlassLensBaker,
): GlassLensHandle {
  const mapUrls = opts.mapUrls ?? 'object'
  const sliceMaps = opts.sliceMaps === true
  const preserveGradients = opts.preserveGradients !== false

  const filter =
    renderer === 'svg'
      ? new GlassLensFilter(id, {
          root: lensRoot(element),
          baker,
          mapUrls,
          sliceMaps,
          preserveGradients,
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
          preserveGradients,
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

  const { styles, syncTint } = createSurfaceStyles(element, backdropHost)

  let disposed = false
  let needsMeasurement = false
  let installed: RenderState | null = null
  let pending: RenderState | null = null
  let backdropCss = ''
  const readSaturation = () =>
    opts.saturation !== undefined && Number.isFinite(opts.saturation)
      ? Math.max(0, opts.saturation)
      : 1

  function cancelPending() {
    if (!pending) return
    pending = null
    host?.cancelPendingUpdate()
  }

  async function bake(force = false, box = measureBox(element)): Promise<boolean> {
    if (!host || disposed) return false
    needsMeasurement = !box
    if (!box) {
      cancelPending()
      return false
    }
    const { width, height } = box
    const input = measureInput(element, opts, width, height, Boolean(safari))
    const { corners, density, lens: params } = input
    const saturation = readSaturation()
    const nextGradients = opts.preserveGradients !== false

    // Filter-only edits neither invalidate maps nor compete with a pending bake,
    // while any superseded or throwing update must cancel older in-flight bakes first.
    const key = opticalKey(input, params, Boolean(safari))
    const target = { width, height, key }
    const matchesPending =
      !force && pending !== null && pending.key === key && sameBox(pending, target)
    if (!matchesPending) cancelPending()

    const backdropTint = syncTint(opts, force)
    const readBackdropState = (
      tint = backdropTint,
      optics: Pick<GlassParams, 'dispersion' | 'frost'> = params,
    ) => ({
      scene: opts.backdropScene ?? null,
      backdrop: opts.backdrop ?? null,
      overlay: opts.backdropOverlay ?? null,
      motion: opts.motion ?? null,
      saturation: readSaturation(),
      preserveGradients: opts.preserveGradients !== false,
      tint,
      optics,
    })

    // User scene synchronization runs inside backdropHost.configure / update. Keep all
    // setters inside the same error and retry path as map generation.
    try {
      filter?.setPreserveGradients(nextGradients, width, height)
    } catch (error) {
      cancelPending()
      throw error
    }
    safari?.attach(element, params, saturation, opts.orientation)
    if (filter) {
      const css = installed
        ? glassLensBackdrop(id, params, saturation)
        : glassLensFallbackBackdrop(params, saturation)
      if (css !== backdropCss) {
        styles.setBackdrop(css)
        backdropCss = css
      }
    }

    // The pending backdrop bake reads the latest options at install time.
    // Applying them to the current SVG here would break rollback if scene sync fails.
    if (matchesPending) return false
    if (!force && installed?.key === key) {
      const sameSize = sameBox(installed, target)
      const canStretch =
        !sameSize &&
        !opts.ellipse &&
        canStretchAtlas(svgHost?.getSlices() ?? null, width, height, density)
      if (sameSize || canStretch) {
        if (filter) {
          if (sameSize || liveStretch?.stretchTo(filter, width, height)) {
            filter.setOptics(params, width, height)
            installed = target
            return true
          }
        } else if (backdropHost) {
          backdropHost.configure({
            ...readBackdropState(),
            ...(canStretch ? { stretch: { width, height, corners } } : {}),
          })
          installed = target
          return true
        } else {
          installed = target
          return true
        }
      }
    }

    pending = target
    const optionsAtStart = opts
    try {
      const applied = backdropHost
        ? await backdropHost.update(input, () =>
            readBackdropState(
              opts === optionsAtStart ? backdropTint : syncTint(opts, false),
              opts === optionsAtStart ? params : resolveGlassParams(opts),
            ),
          )
        : await host.update(input)
      if (!applied || disposed || pending !== target) return false
      installed = target
      if (filter) {
        const latest = opts === optionsAtStart ? params : resolveGlassParams(opts)
        if (latest !== params) filter.setOptics(latest, width, height)
        liveStretch?.reset()
        backdropCss = glassLensBackdrop(id, latest, readSaturation())
        styles.setBackdrop(backdropCss)
      }
      return true
    } catch (error) {
      if (disposed || pending !== target) return false
      throw error
    } finally {
      if (pending === target) pending = null
    }
  }

  function requestBake(box = measureBox(element)) {
    void bake(false, box).catch((error: unknown) => {
      if (disposed) return
      if (opts.onBakeError) opts.onBakeError(error)
      else console.error('glass lens: update failed', error)
    })
  }

  const stopWatching = watchSize(element, () => {
    if (disposed) return
    const box = measureBox(element)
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
      if (filter && previous.motion !== opts.motion) setMotion(opts.motion ?? null)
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
      host?.dispose()
      styles.restoreAll()
    },
  }
}
