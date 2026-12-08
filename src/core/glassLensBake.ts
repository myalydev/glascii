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

export interface GlassLensBakedImages {
  width: number
  height: number
  maxOffset: number
  lightMax: number
  shadeMax: number
  shadowShade: boolean
  displacement: Blob
  displacementY: Blob | null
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
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    canvas.width = 0
    canvas.height = 0
    throw new Error('glass lens: 2D canvas unavailable')
  }
  context.putImageData(new ImageData(rgba, width, height), 0, 0)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0
      canvas.height = 0
      if (blob) resolve(blob)
      else reject(new Error('glass lens: PNG encode failed'))
    }, 'image/png')
  })
}

async function encodeList(
  sources: readonly (Uint8ClampedArray<ArrayBuffer> | null)[],
  width: number,
  height: number,
  page?: { signal?: AbortSignal },
): Promise<Array<Blob | null>> {
  const encode = (rgba: Uint8ClampedArray<ArrayBuffer> | null) => (rgba ? encodeMap(rgba, width, height) : null)
  if (!page) return Promise.all(sources.map(encode))
  const encoded: Array<Blob | null> = []
  for (const source of sources) {
    if (!source) {
      encoded.push(null)
      continue
    }
    page.signal?.throwIfAborted()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    page.signal?.throwIfAborted()
    encoded.push(await encodeMap(source, width, height))
  }
  return encoded
}

export async function bakeGlassLensImages(input: GlassLensFieldInput, slice = false): Promise<GlassLensBakedImages> {
  const analytical = slice ? analyticalGlassLensSlicePlan(input) : null
  if (analytical) {
    const raw = bakeGlassLensMapsRaw(input, analytical.axes)
    const { displacement, displacementY } = splitGlassLensOpaqueXY(raw.displacement)
    return await encodeSvgMaps({ ...raw, displacement, displacementY }, analytical.slices)
  }
  const raw = bakeGlassLensMapsRaw(input)
  return await finalizeRawAndEncode(raw, input, slice)
}

export async function bakeGlassLensImagesOnPage(
  input: GlassLensFieldInput,
  signal?: AbortSignal,
  slice = false,
): Promise<GlassLensBakedImages> {
  const analytical = slice ? analyticalGlassLensSlicePlan(input) : null
  if (analytical) {
    const raw = await bakeGlassLensMapsRawCooperatively(input, signal, analytical.axes)
    signal?.throwIfAborted()
    const { displacement, displacementY } = splitGlassLensOpaqueXY(raw.displacement)
    return encodeSvgMaps({ ...raw, displacement, displacementY }, analytical.slices, { signal })
  }
  const raw = await bakeGlassLensMapsRawCooperatively(input, signal)
  signal?.throwIfAborted()
  return finalizeRawAndEncode(raw, input, slice, { signal })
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

async function finalizeRawAndEncode(
  raw: GlassLensMaps,
  input: Pick<GlassLensFieldInput, 'width' | 'height'>,
  slice: boolean,
  page?: { signal?: AbortSignal },
): Promise<GlassLensBakedImages> {
  const sliced = slice ? sliceGlassLensMaps(raw, input.width, input.height) : null
  if (sliced) return await encodeSvgMaps(sliced.maps, sliced.slices, page)
  packGlassLensGreyAlphaInPlace(raw.displacement)
  return await encodeSvgMaps(raw, undefined, page)
}

async function encodeSvgMaps(
  maps: GlassLensMaps,
  slices: GlassLensSlices | undefined,
  page?: { signal?: AbortSignal },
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
  return {
    width: maps.width,
    height: maps.height,
    maxOffset: maps.maxOffset,
    lightMax: maps.lightMax,
    shadeMax: maps.shadeMax,
    shadowShade: maps.shadowShade,
    displacement,
    displacementY: displacementY ?? null,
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
