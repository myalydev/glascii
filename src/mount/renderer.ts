import { GlassLensBackdropHost } from '../core/glassLensBackdropHost.js'
import type { GlassLensBakedImages } from '../core/glassLensBake.js'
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
import { lensRoot } from '../core/lensRoot.js'
import { opticalKey } from '../core/mapKey.js'
import { canStretchAtlas } from '../core/pieces.js'
import { createRoundResize, roundKey } from '../core/roundResize.js'
import { watchSize } from '../core/visibility.js'
import type { ActiveGlassRenderer, GlassLensHandle, MountGlassLensOptions } from '../mount.js'

import { createSurfaceStyles, measureBox, measureInput } from './element.js'

const RESIZE_SETTLE_MS = 85

interface RenderState {
  width: number
  height: number
  key: string
  radial: string | null
  followResize?: boolean
  preview?: GlassLensBakedImages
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
  let liveStretch = filter && sliceMaps ? createGlassLensLiveStretch() : null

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

  const { styles, syncTint } = createSurfaceStyles(element, backdropHost)

  const view = element.ownerDocument.defaultView
  let disposed = false
  let needsMeasurement = false
  let installed: RenderState | null = null
  let pending: RenderState | null = null
  let round: ReturnType<typeof createRoundResize> | null = null
  let settleFrame: number | undefined
  let lastResize = 0

  // Wait for both a quiet interval and a complete layout frame. A long paint
  // can exhaust a timer before the next ResizeObserver delivery.
  function settleRound() {
    if (!view || !round) return
    if (performance.now() - lastResize < RESIZE_SETTLE_MS) {
      settleFrame = view.requestAnimationFrame(settleRound)
      return
    }
    const observed = lastResize
    settleFrame = view.requestAnimationFrame(() => {
      settleFrame = undefined
      const box = measureBox(element)
      if (observed !== lastResize) settleRound()
      else requestBake(box, !!box && sameBox(installed, box))
    })
  }

  function stopRound() {
    if (settleFrame !== undefined) view?.cancelAnimationFrame(settleFrame)
    settleFrame = undefined
    round?.dispose()
    round = null
  }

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
      stopRound()
      cancelPending()
      return false
    }
    const { width, height } = box
    const input = measureInput(element, opts, width, height, Boolean(safari))
    const { corners, density, lens: params } = input
    const saturation = readSaturation()

    // These setters may run user scene code. Keep them inside the same error and
    // retry path as map generation, including an explicit refresh after failure.
    if (backdropHost) {
      backdropHost.setScene(opts.backdropScene ?? null)
      backdropHost.setBackdrop(opts.backdrop ?? null)
      backdropHost.setOverlay(opts.backdropOverlay ?? null)
      backdropHost.setMotion(opts.motion ?? null)
      backdropHost.setSaturation(saturation)
    }
    syncTint(opts, force)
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

    // Filter-only edits neither invalidate maps nor compete with a pending bake.
    const key = opticalKey(input, params, Boolean(safari))
    const radial = svgHost ? roundKey(input) : null
    const target: RenderState = { width, height, key, radial }
    if (!force && pending?.key === key && sameBox(pending, target)) return false
    // Don't starve the first map when layout is already animating on mount.
    // As soon as it decodes we can project it onto the latest measured box.
    if (!force && !installed && radial && pending?.radial === radial) {
      pending.followResize = true
      return false
    }
    cancelPending()
    if (!force && installed?.key === key && !installed.preview) {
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

    const changed = !sameBox(installed, target)
    if (
      !force &&
      svgHost &&
      radial &&
      installed?.radial === radial &&
      (round || (changed && (key !== installed.key || !svgHost.getSlices())))
    ) {
      const source = svgHost.getBakedImages()
      const baked = svgHost.getBakedBox()
      if (source && baked) {
        if (filter) liveStretch ??= createGlassLensLiveStretch()
        round ??= createRoundResize(baker, mapUrls, source, baked, requestBake, reportError)
        const preview = round.select(input)
        target.preview = preview
        if (changed || settleFrame === undefined) lastResize = performance.now()
        if (settleFrame === undefined) settleRound()
        // Rebuild the filter only when the source or the crop topology changes.
        if (
          installed.preview === preview &&
          Math.sign(installed.width - installed.height) === Math.sign(width - height)
        ) {
          if (filter) liveStretch?.stretchTo(filter, width, height)
          else backdropHost?.stretchTo(width, height, corners)
          svgHost.setOptics(params, width, height)
          installed = target
          return true
        }
      }
    }
    if (!target.preview) stopRound()
    pending = target
    const optionsAtStart = opts
    try {
      const updated = svgHost
        ? await svgHost.update(input, target.preview)
        : await safari?.update(input)
      if (!updated || disposed || pending !== target) return false
      installed = target
      const latest = opts === optionsAtStart ? params : resolveGlassParams(opts)
      if (latest !== params) svgHost?.setOptics(latest, width, height)
      if (filter) {
        liveStretch?.reset()
        backdropCss = glassLensBackdrop(id, latest, readSaturation())
        styles.setBackdrop(backdropCss)
      }
      if (target.followResize) requestBake()
      return true
    } catch (error) {
      if (disposed || pending !== target) return false
      throw error
    } finally {
      if (pending === target) pending = null
    }
  }

  function reportError(error: unknown) {
    if (disposed) return
    if (opts.onBakeError) opts.onBakeError(error)
    else console.error('glass lens: update failed', error)
  }

  function requestBake(box = measureBox(element), force = false) {
    void bake(force, box).catch(reportError)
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
      stopRound()
      stopWatching?.()
      host?.dispose()
      styles.restoreAll()
    },
  }
}
