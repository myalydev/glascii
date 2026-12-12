// Decoded Blob-to-URL lease pool and browser capability detection.

import type { GlassLensCornerShape } from './glassLensGeometry.js'

export type GlassLensMapUrls = 'object' | 'data'

export interface GlassLensMapLease {
  url: Promise<string>
  release(): void
}

interface DecodedMap {
  references: number
  url: Promise<string>
  release(): void
}

const CHROMIUM_UA_RE = /(?:\b|Headless)Chrom(e|ium)\/\d/
const IOS_UA_RE = /\b(CriOS|FxiOS|EdgiOS|OPiOS|iPhone|iPad|iPod)\b/
const GECKO_UA_RE = /\bGecko\/\d/

// Chromium honors `backdrop-filter: url()`; WebKit (including all iOS browsers) and Gecko ignore it.
// A wrong `true` paints a flat pane while a wrong `false` still gets the fallback path, so stay strict.
export function supportsGlassLensBackdrop(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent)
  if (GECKO_UA_RE.test(ua)) return false
  if (CHROMIUM_UA_RE.test(ua) && !IOS_UA_RE.test(ua)) {
    return true
  }
  if (userAgent !== undefined || typeof window === 'undefined') return false
  // Catch DevTools mobile UA spoofing on live Blink engines. Only Blink-exclusive globals count:
  // Firefox 151 ships Document Picture-in-Picture, so that API no longer identifies Blink.
  return 'webkitRequestFileSystem' in window || 'EyeDropper' in window
}

// Align SDF corners with CSS clipping when `corner-shape` is unsupported.
export function resolveSupportedGlassCornerShape(
  shape: GlassLensCornerShape | undefined,
): GlassLensCornerShape | undefined {
  if (!shape || shape === 'round') return shape
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return shape
  return CSS.supports('corner-shape', shape) ? shape : 'round'
}

function dataUrl(blob: Blob, track: (reader: FileReader) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    track(reader)
    reader.onabort = () => reject(new DOMException('Glass map released', 'AbortError'))
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('glass lens: map did not encode'))
    reader.readAsDataURL(blob)
  })
}

function releaseUrl(url: string): void {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url)
}

// Decode before exposing the URL so filter swaps never flash an unloaded <feImage>.
function decodedMap(
  blob: Blob,
  kind: GlassLensMapUrls,
  onError: () => void,
): Pick<DecodedMap, 'url' | 'release'> {
  let source: string | null = null
  let image: HTMLImageElement | null = null
  let reader: FileReader | null = null
  let cancelled = false
  let settled = false
  let rejectPending: ((error: Error) => void) | null = null
  const releaseSource = () => {
    reader?.abort()
    reader = null
    if (image) image.src = ''
    image = null
    if (source) releaseUrl(source)
    source = null
  }
  const url = new Promise<string>((resolve, reject) => {
    rejectPending = reject
    void (async () => {
      try {
        const nextUrl = kind === 'object' ? URL.createObjectURL(blob) : await dataUrl(blob, (active) => { reader = active })
        reader = null
        source = nextUrl
        if (cancelled) throw new DOMException('Glass map released', 'AbortError')
        image = new Image()
        image.src = nextUrl
        await image.decode()
        if (cancelled) {
          releaseSource()
          return
        }
        settled = true
        rejectPending = null
        resolve(nextUrl)
      } catch (error) {
        releaseSource()
        if (!settled) {
          settled = true
          rejectPending = null
          // URL construction can fail synchronously before the pool entry exists.
          reject(error)
          if (!cancelled) queueMicrotask(onError)
        }
      }
    })()
  })
  return {
    url,
    release() {
      if (cancelled) return
      cancelled = true
      releaseSource()
      if (!settled) {
        settled = true
        const reject = rejectPending
        rejectPending = null
        reject?.(new DOMException('Glass map released', 'AbortError'))
      }
    },
  }
}

const decodedMaps: Record<GlassLensMapUrls, WeakMap<Blob, DecodedMap>> = {
  object: new WeakMap(),
  data: new WeakMap(),
}

export function acquireGlassLensMap(blob: Blob, kind: GlassLensMapUrls): GlassLensMapLease {
  const pool = decodedMaps[kind]
  let entry = pool.get(blob)
  if (!entry) {
    const created: DecodedMap = {
      references: 0,
      ...decodedMap(blob, kind, () => {
        if (pool.get(blob) === created) pool.delete(blob)
      }),
    }
    pool.set(blob, created)
    entry = created
  }
  const shared = entry
  shared.references += 1
  let released = false
  let settled = false
  let rejectPending: ((error: Error) => void) | null = null
  const url = new Promise<string>((resolve, reject) => {
    rejectPending = reject
    shared.url.then(
      (resolved) => {
        if (settled) return
        settled = true
        rejectPending = null
        resolve(resolved)
      },
      (error) => {
        if (settled) return
        settled = true
        rejectPending = null
        reject(error)
      },
    )
  })
  return {
    url,
    release() {
      if (released) return
      released = true
      if (!settled) {
        settled = true
        const reject = rejectPending
        rejectPending = null
        reject?.(new DOMException('Glass map lease released', 'AbortError'))
      }
      shared.references -= 1
      if (shared.references !== 0) return
      if (pool.get(blob) === shared) pool.delete(blob)
      shared.release()
    },
  }
}

type MapUrls<T> = { [K in keyof T]: T[K] extends Blob ? string : string | null }

function releaseAll(batch: GlassLensMapLease[]): void {
  for (const lease of batch) lease.release()
}

/** One installed batch and at most one decoding replacement per renderer. */
export class LensMapSet {
  private active: GlassLensMapLease[] = []
  private decoding: GlassLensMapLease[] | null = null

  async replace<T extends (Blob | null)[]>(
    kind: GlassLensMapUrls,
    blobs: [...T],
    install: (urls: MapUrls<T>) => void,
  ): Promise<boolean> {
    this.cancel()
    const next: GlassLensMapLease[] = []
    this.decoding = next
    try {
      const urls = await Promise.all(blobs.map((blob) => {
        if (!blob) return null
        const lease = acquireGlassLensMap(blob, kind)
        next.push(lease)
        return lease.url
      }))
      if (this.decoding !== next) return false
      // Promise.all preserves the order and null slots of the input tuple.
      install(urls as MapUrls<T>)
      if (this.decoding !== next) return false
      this.decoding = null
      const previous = this.active
      this.active = next
      releaseAll(previous)
      return true
    } catch (error) {
      if (this.decoding !== next) return false
      this.cancel()
      throw error
    }
  }

  cancel(): void {
    if (!this.decoding) return
    const batch = this.decoding
    this.decoding = null
    releaseAll(batch)
  }

  dispose(): void {
    this.cancel()
    releaseAll(this.active)
    this.active = []
  }
}
