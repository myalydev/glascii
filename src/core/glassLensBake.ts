// Single bake-and-encode entrypoint shared by the worker (`serveGlassLensBakes`) and page fallback.

import {
  bakeGlassLensMapsRaw,
  bakeGlassLensMapsRawCooperatively,
  type GlassLensFieldInput,
  type GlassLensMaps,
} from './glassLensField.js'
import {
  bakeGlassLensSafariMapsRaw,
  bakeGlassLensSafariMapsRawCooperatively,
  packGlassLensGreyAlphaInPlace,
  splitGlassLensOpaqueXY,
  type GlassLensSafariMaps,
} from './glassLensPack.js'
import { analyticalGlassLensSlicePlan, sliceGlassLensMaps, type GlassLensSlices } from './glassLensSlices.js'
import type { GlassLensBakeRequest, GlassLensBakeResponse } from './glassLensBakeProtocol.js'
import type { LensStrips } from './pieces.js'

export interface GlassLensBakedImages {
  width: number
  height: number
  maxOffset: number
  lightMax: number
  shadeMax: number
  shadowShade: boolean
  displacement: Blob
  displacementY: Blob | null
  strips?: { x: LensStrips<Blob>; y: LensStrips<Blob> }
  light: Blob | null
  shade: Blob | null
  slices?: GlassLensSlices
}

export interface GlassLensSafariBakedImages {
  width: number
  height: number
  light: Blob | null
  bevelMask: Blob | null
  bevelBg: Blob | null
}

async function encodeMap(rgba: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const offscreen = new OffscreenCanvas(width, height)
    if (typeof offscreen.convertToBlob === 'function') {
      const context = offscreen.getContext('2d', { willReadFrequently: true })
      if (context) {
        try {
          context.putImageData(new ImageData(rgba, width, height), 0, 0)
          return await offscreen.convertToBlob({ type: 'image/png' })
        } finally {
          // Release backing store immediately under WebKit canvas memory limits.
          offscreen.width = 0
          offscreen.height = 0
        }
      }
    }
    offscreen.width = 0
    offscreen.height = 0
  }
  if (typeof document === 'undefined') throw new Error('glass lens: OffscreenCanvas 2D unavailable')
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('glass lens: 2D canvas unavailable')
    context.putImageData(new ImageData(rgba, width, height), 0, 0)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('glass lens: PNG encode failed'))
      }, 'image/png')
    })
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

async function encodeList(
  sources: readonly (Uint8ClampedArray<ArrayBuffer> | null)[],
  width: number,
  height: number,
  page?: { signal?: AbortSignal },
): Promise<Array<Blob | null>> {
  const encode = (rgba: Uint8ClampedArray<ArrayBuffer> | null) => (rgba ? encodeMap(rgba, width, height) : null)
  if (!page) return Promise.all(sources.map(encode))
  // Yield after the CPU work, then await each asynchronous PNG encode. One
  // backing store at a time bounds memory without a timer per channel.
  page.signal?.throwIfAborted()
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  const encoded: Array<Blob | null> = []
  for (const source of sources) {
    page.signal?.throwIfAborted()
    encoded.push(await encode(source))
  }
  return encoded
}

export async function bakeGlassLensImages(input: GlassLensFieldInput, slice = false): Promise<GlassLensBakedImages> {
  const analytical = slice ? analyticalGlassLensSlicePlan(input) : null
  const raw = bakeGlassLensMapsRaw(input, analytical?.axes)
  return await finalizeRawAndEncode(raw, input, slice, analytical?.slices)
}

export async function bakeGlassLensImagesOnPage(
  input: GlassLensFieldInput,
  signal?: AbortSignal,
  slice = false,
): Promise<GlassLensBakedImages> {
  const analytical = slice ? analyticalGlassLensSlicePlan(input) : null
  const raw = await bakeGlassLensMapsRawCooperatively(input, signal, analytical?.axes)
  signal?.throwIfAborted()
  return finalizeRawAndEncode(raw, input, slice, analytical?.slices, { signal })
}

export async function bakeGlassLensSafariImages(input: GlassLensFieldInput): Promise<GlassLensSafariBakedImages> {
  const packed = bakeGlassLensSafariMapsRaw(input)
  return await encodeSafariMaps(packed)
}

export async function bakeGlassLensSafariImagesOnPage(
  input: GlassLensFieldInput,
  signal?: AbortSignal,
): Promise<GlassLensSafariBakedImages> {
  const packed = await bakeGlassLensSafariMapsRawCooperatively(input, signal)
  signal?.throwIfAborted()
  return encodeSafariMaps(packed, { signal })
}

function finalizeRawAndEncode(
  raw: GlassLensMaps,
  input: Pick<GlassLensFieldInput, 'width' | 'height' | 'displacementStrips'>,
  slice: boolean,
  atlas: GlassLensSlices | undefined,
  page?: { signal?: AbortSignal },
): Promise<GlassLensBakedImages> {
  if (atlas) {
    return encodeSvgMaps({ ...raw, ...splitGlassLensOpaqueXY(raw.displacement) }, atlas, page, input.displacementStrips)
  }
  const sliced = slice ? sliceGlassLensMaps(raw, input.width, input.height) : null
  if (sliced) return encodeSvgMaps(sliced.maps, sliced.slices, page, input.displacementStrips)
  packGlassLensGreyAlphaInPlace(raw.displacement)
  return encodeSvgMaps(raw, undefined, page)
}

// atlasLines puts the repeated samples first. Copy whole RGBA texels, retaining
// both guard pixels and the full sampling pitch on the non-stretched axis.
function encodeStrips(
  pixels: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): Promise<LensStrips<Blob>> {
  const column = new Uint8ClampedArray(height * 4)
  for (let y = 0; y < height; y++) {
    const start = y * width * 4
    column.set(pixels.subarray(start, start + 4), y * 4)
  }
  return Promise.all([
    encodeMap(column, 1, height),
    encodeMap(pixels.subarray(0, width * 4), width, 1),
    encodeMap(pixels.subarray(0, 4), 1, 1),
  ])
}

async function encodeSvgMaps(
  maps: GlassLensMaps,
  slices: GlassLensSlices | undefined,
  page?: { signal?: AbortSignal },
  split = false,
): Promise<GlassLensBakedImages> {
  const [displacement, displacementY, light, shade] = await encodeList(
    [
      maps.displacement,
      maps.displacementY ?? null,
      maps.lightMax > 0 ? maps.light : null,
      maps.shadeMax > 0 ? maps.shade : null,
    ],
    maps.width,
    maps.height,
    page,
  )
  if (!displacement) throw new Error('glass lens: displacement encode failed')
  let strips: GlassLensBakedImages['strips']
  if (split && slices?.columns && slices.rows && maps.displacementY) {
    page?.signal?.throwIfAborted()
    try {
      const [x, y] = await Promise.all([
        encodeStrips(maps.displacement, maps.width, maps.height),
        encodeStrips(maps.displacementY, maps.width, maps.height),
      ])
      strips = { x, y }
    } catch {
      // The original full-resolution atlases are sufficient on their own.
    }
    page?.signal?.throwIfAborted()
  }
  return {
    width: maps.width,
    height: maps.height,
    maxOffset: maps.maxOffset,
    lightMax: maps.lightMax,
    shadeMax: maps.shadeMax,
    shadowShade: maps.shadowShade,
    displacement,
    displacementY: displacementY ?? null,
    ...(strips ? { strips } : {}),
    light: light ?? null,
    shade: shade ?? null,
    ...(slices ? { slices } : {}),
  }
}

async function encodeSafariMaps(
  packed: GlassLensSafariMaps,
  page?: { signal?: AbortSignal },
): Promise<GlassLensSafariBakedImages> {
  const [light, bevelMask, bevelBg] = await encodeList(
    [packed.light, packed.bevelMask, packed.bevelBg],
    packed.width,
    packed.height,
    page,
  )
  return {
    width: packed.width,
    height: packed.height,
    light: light ?? null,
    bevelMask: bevelMask ?? null,
    bevelBg: bevelBg ?? null,
  }
}

export interface GlassLensBakeServiceScope {
  onmessage: ((event: MessageEvent<GlassLensBakeRequest>) => void) | null
  postMessage: (message: GlassLensBakeResponse) => void
}

// Deduplicates replayed request keys resent after WebKit worker `ready`.
export function serveGlassLensBakes(scope: GlassLensBakeServiceScope): void {
  let lastKey = -1
  scope.onmessage = (event) => {
    const request = event.data
    if (request.key === lastKey) return
    lastKey = request.key
    if (request.type === 'bake') {
      bakeGlassLensImages(request.input, request.slice === true).then(
        (images) => scope.postMessage({ type: 'baked', key: request.key, images }),
        (error: unknown) =>
          scope.postMessage({
            type: 'error',
            key: request.key,
            message: error instanceof Error ? error.message : 'glass lens bake failed',
          }),
      )
      return
    }
    if (request.type === 'bake-safari') {
      bakeGlassLensSafariImages(request.input).then(
        (images) => scope.postMessage({ type: 'baked-safari', key: request.key, images }),
        (error: unknown) =>
          scope.postMessage({
            type: 'error',
            key: request.key,
            message: error instanceof Error ? error.message : 'glass lens safari bake failed',
          }),
      )
    }
  }
  scope.postMessage({ type: 'ready' })
}
