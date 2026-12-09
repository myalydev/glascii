// Serialized worker bake queue with LRU blob caching and cooperative page fallback.

import type {
  GlassLensBakedImages,
  GlassLensSafariBakedImages,
} from './glassLensBake.js'
import type { GlassLensBakeRequest, GlassLensBakeResponse } from './glassLensBakeProtocol.js'
import type { GlassLensFieldInput } from './glassLensField.js'

const CANVAS_UNAVAILABLE_RE = /OffscreenCanvas|2D canvas unavailable/i

export interface GlassLensBakeWorkerLike {
  postMessage(message: GlassLensBakeRequest): void
  onmessage: ((event: MessageEvent<GlassLensBakeResponse>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  terminate(): void
}

export interface GlassLensBaker {
  bake(slot: string, input: GlassLensFieldInput, options?: { slice?: boolean }): Promise<GlassLensBakedImages | null>
  bakeSafari(slot: string, input: GlassLensFieldInput): Promise<GlassLensSafariBakedImages | null>
  cancel(slot: string): void
  dispose(): void
}

type BakedPayload =
  | { readonly kind: 'svg'; readonly images: GlassLensBakedImages }
  | { readonly kind: 'safari'; readonly images: GlassLensSafariBakedImages }

interface Pending {
  kind: 'svg' | 'safari'
  input: GlassLensFieldInput
  slice: boolean
  signature: string
  resolve: (payload: BakedPayload | null) => void
  reject: (error: unknown) => void
}

interface InFlight extends Pending {
  slot: string
  key: number
  cancelled: boolean
  abort: AbortController
}

const BAKE_DEADLINE_MS = 10_000
const CACHE_BYTES = 16 * 1024 * 1024
const CACHE_ENTRIES = 64
const CACHE_DELIVERIES_PER_TASK = 4

// Quantize sub-pixel layout jitter (0.25 px) so identical cards share cached bakes.
const quantizeSize = (value: number) => Math.round(value * 4) / 4

function signature(kind: 'svg' | 'safari', input: GlassLensFieldInput, slice: boolean): string {
  const { params: p, corners: c, orientation: o } = input
  return JSON.stringify([
    kind,
    slice,
    quantizeSize(input.width), quantizeSize(input.height), Number(input.density.toFixed(4)),
    quantizeSize(c.topLeft), quantizeSize(c.topRight), quantizeSize(c.bottomRight), quantizeSize(c.bottomLeft),
    input.cornerShape ?? 'round', input.ellipse === true, Number((o?.rotation ?? 0).toFixed(3)), o?.mirrored ?? false,
    // Frost is CSS blur; dispersion affects pixel maps only in Safari's bevel caustic.
    p.lightAngle, p.lightIntensity, p.refraction, p.depth, p.splay,
    kind === 'safari' ? p.dispersion : 0,
    input.innerShadows ?? [],
  ])
}

function payloadBytes(payload: BakedPayload): number {
  if (payload.kind === 'svg') {
    const { images } = payload
    return images.displacement.size + (images.displacementY?.size ?? 0) + (images.light?.size ?? 0) + (images.shade?.size ?? 0)
  }
  const { images } = payload
  return (images.light?.size ?? 0) + (images.bevelMask?.size ?? 0) + (images.bevelBg?.size ?? 0)
}

function snapshotInput(input: GlassLensFieldInput): GlassLensFieldInput {
  return {
    ...input,
    corners: { ...input.corners },
    params: { ...input.params },
    ...(input.orientation ? { orientation: { ...input.orientation } } : {}),
    ...(input.innerShadows
      ? {
          innerShadows: input.innerShadows.map((shadow) => ({
            ...shadow,
            amount: [shadow.amount[0], shadow.amount[1], shadow.amount[2]] as const,
          })),
        }
      : {}),
  }
}

export function createGlassLensBaker(
  options: {
    workerFactory?: () => GlassLensBakeWorkerLike
    fallback?: (input: GlassLensFieldInput, signal: AbortSignal, slice: boolean) => Promise<GlassLensBakedImages>
    safariFallback?: (input: GlassLensFieldInput, signal: AbortSignal) => Promise<GlassLensSafariBakedImages>
    deadlineMs?: number
  } = {},
): GlassLensBaker {
  const fallback =
    options.fallback ??
    (async (input: GlassLensFieldInput, signal: AbortSignal, slice: boolean) => {
      const { bakeGlassLensImagesOnPage } = await import('./glassLensBake.js')
      return bakeGlassLensImagesOnPage(input, signal, slice)
    })
  const safariFallback =
    options.safariFallback ??
    (async (input: GlassLensFieldInput, signal: AbortSignal) => {
      const { bakeGlassLensSafariImagesOnPage } = await import('./glassLensBake.js')
      return bakeGlassLensSafariImagesOnPage(input, signal)
    })
  const deadlineMs = options.deadlineMs ?? BAKE_DEADLINE_MS
  const pending = new Map<string, Pending>()
  const cache = new Map<string, { payload: BakedPayload; bytes: number }>()
  let cacheBytes = 0
  let inFlight: InFlight | null = null
  let nextKey = 1
  let worker: GlassLensBakeWorkerLike | null | 'dead' = null
  let disposed = false
  let deadline: ReturnType<typeof setTimeout> | null = null
  let delivery: (() => void) | null = null
  let delivered = 0

  const clearDeadline = () => {
    if (deadline !== null) clearTimeout(deadline)
    deadline = null
  }
  const abortInFlight = () => {
    if (!inFlight || inFlight.cancelled) return
    inFlight.cancelled = true
    inFlight.abort.abort()
    inFlight.resolve(null)
  }
  const remember = (entry: InFlight, payload: BakedPayload) => {
    const bytes = payloadBytes(payload)
    if (bytes > CACHE_BYTES) return
    const existing = cache.get(entry.signature)
    if (existing) {
      cache.delete(entry.signature)
      cacheBytes -= existing.bytes
    }
    cache.set(entry.signature, { payload, bytes })
    cacheBytes += bytes
    while (cacheBytes > CACHE_BYTES || cache.size > CACHE_ENTRIES) {
      const oldest = cache.entries().next()
      if (oldest.done) break
      cache.delete(oldest.value[0])
      cacheBytes -= oldest.value[1].bytes
    }
  }
  const settle = (key: number, payload: BakedPayload | null, error?: unknown) => {
    if (!inFlight || inFlight.key !== key) return
    const entry = inFlight
    inFlight = null
    clearDeadline()
    if (payload) remember(entry, payload)
    if (!entry.cancelled) {
      if (error !== undefined) entry.reject(error)
      else entry.resolve(payload)
    }
    pump()
  }
  const pageBake = (entry: InFlight) => {
    void Promise.resolve().then(async (): Promise<BakedPayload | null> => {
      if (entry.cancelled || disposed) return null
      if (entry.kind === 'safari') {
        return { kind: 'safari', images: await safariFallback(entry.input, entry.abort.signal) }
      }
      return { kind: 'svg', images: await fallback(entry.input, entry.abort.signal, entry.slice) }
    }).then(
      (payload) => settle(entry.key, payload),
      (error: unknown) => settle(entry.key, null, error),
    )
  }
  const detachWorker = () => {
    if (worker && worker !== 'dead') {
      worker.onmessage = null
      worker.onerror = null
      worker.terminate()
    }
    worker = 'dead'
  }
  const retireWorker = (target: GlassLensBakeWorkerLike) => {
    if (worker !== target || disposed) return
    clearDeadline()
    detachWorker()
    if (!inFlight) return
    inFlight.key = nextKey++
    if (inFlight.cancelled) settle(inFlight.key, null)
    else pageBake(inFlight)
  }
  const postRequest = (targetWorker: GlassLensBakeWorkerLike, entry: InFlight) => {
    if (entry.kind === 'safari') {
      targetWorker.postMessage({ type: 'bake-safari', key: entry.key, input: entry.input })
    } else {
      targetWorker.postMessage({ type: 'bake', key: entry.key, input: entry.input, ...(entry.slice ? { slice: true } : {}) })
    }
  }
  const ensureWorker = (): GlassLensBakeWorkerLike | null => {
    if (worker === 'dead') return null
    if (worker) return worker
    if (!options.workerFactory) {
      worker = 'dead'
      return null
    }
    let target: GlassLensBakeWorkerLike
    try {
      target = options.workerFactory()
    } catch {
      worker = 'dead'
      return null
    }
    worker = target
    target.onmessage = (event) => {
      if (worker !== target || disposed) return
      const response = event.data
      if (response.type === 'ready') {
        // WebKit can drop messages posted before async worker startup installs onmessage.
        if (inFlight?.cancelled) {
          settle(inFlight.key, null)
        } else if (inFlight) {
          try { postRequest(target, inFlight) } catch { retireWorker(target) }
        }
        return
      }
      if (response.type === 'baked') settle(response.key, { kind: 'svg', images: response.images })
      else if (response.type === 'baked-safari') settle(response.key, { kind: 'safari', images: response.images })
      else if (CANVAS_UNAVAILABLE_RE.test(response.message)) retireWorker(target)
      else settle(response.key, null, new Error(response.message))
    }
    target.onerror = () => retireWorker(target)
    return target
  }

  const scheduleDelivery = () => {
    let finished = false
    let frame: number | null = null
    const run = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      if (frame !== null) cancelAnimationFrame(frame)
      delivery = null
      delivered = 0
      pump()
    }
    const frames = typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function'
    const timer = setTimeout(run, frames ? 100 : 0)
    if (frames) frame = requestAnimationFrame(run)
    delivery = () => {
      finished = true
      clearTimeout(timer)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }

  function pump(): void {
    if (inFlight || disposed || delivery !== null) return
    if (delivered >= CACHE_DELIVERIES_PER_TASK) {
      scheduleDelivery()
      return
    }
    while (pending.size) {
      const first = pending.entries().next()
      if (first.done) break
      const [slot, entry] = first.value
      pending.delete(slot)
      const hit = cache.get(entry.signature)
      if (hit) {
        cache.delete(entry.signature)
        cache.set(entry.signature, hit)
        entry.resolve(hit.payload)
        delivered += 1
        if (delivered >= CACHE_DELIVERIES_PER_TASK) {
          scheduleDelivery()
          return
        }
        continue
      }
      const key = nextKey++
      const running: InFlight = { ...entry, slot, key, cancelled: false, abort: new AbortController() }
      inFlight = running
      const target = ensureWorker()
      if (!target) {
        pageBake(running)
        return
      }
      deadline = setTimeout(() => {
        deadline = null
        if (inFlight?.key === key) retireWorker(target)
      }, deadlineMs)
      try {
        postRequest(target, running)
      } catch {
        retireWorker(target)
      }
      return
    }
  }

  const cancel = (slot: string) => {
    const waiting = pending.get(slot)
    pending.delete(slot)
    waiting?.resolve(null)
    if (inFlight?.slot === slot) abortInFlight()
  }

  const enqueue = (
    slot: string,
    kind: 'svg' | 'safari',
    input: GlassLensFieldInput,
    slice: boolean,
  ): Promise<BakedPayload | null> => {
    if (disposed) return Promise.resolve(null)
    pending.get(slot)?.resolve(null)
    if (inFlight?.slot === slot) abortInFlight()
    const snapshot = snapshotInput(input)
    return new Promise((resolve, reject) => {
      pending.set(slot, { kind, input: snapshot, slice, signature: signature(kind, snapshot, slice), resolve, reject })
      pump()
    })
  }

  return {
    bake(slot, input, bakeOptions) {
      return enqueue(slot, 'svg', input, bakeOptions?.slice === true).then((payload) =>
        payload?.kind === 'svg' ? payload.images : null,
      )
    },
    bakeSafari(slot, input) {
      return enqueue(slot, 'safari', input, false).then((payload) =>
        payload?.kind === 'safari' ? payload.images : null,
      )
    },
    cancel,
    dispose() {
      if (disposed) return
      disposed = true
      clearDeadline()
      delivery?.()
      delivery = null
      detachWorker()
      for (const entry of pending.values()) entry.resolve(null)
      pending.clear()
      abortInFlight()
      inFlight = null
      cache.clear()
      cacheBytes = 0
    },
  }
}
