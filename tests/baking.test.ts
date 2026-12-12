import { expect, test } from 'bun:test'
import {
  analyticalGlassLensSlicePlan,
  bakeGlassLensMapsRaw,
  bakeGlassLensMapsRawCooperatively,
  createGlassLensBaker,
  GLASS_PRESETS,
  type GlassLensFieldInput,
} from '../src/core/index.js'
import { canStretchAtlas } from '../src/core/pieces.js'
import {
  bakeGlassLensSafariMapsRaw,
  bakeGlassLensSafariMapsRawCooperatively,
} from '../src/core/glassLensPack.js'

const card: GlassLensFieldInput = {
  width: 640,
  height: 56,
  corners: { topLeft: 28, topRight: 28, bottomRight: 28, bottomLeft: 28 },
  density: 2,
  params: GLASS_PRESETS.clear.params,
}

test('an analytical pill stretches along the sliced axis only at compatible pitches', () => {
  for (const density of [1, 1.25, 1.5, 2, 3]) {
    const plan = analyticalGlassLensSlicePlan({ ...card, density })
    if (!plan) throw new Error('Expected an analytical atlas')
    expect(plan.slices.rows).toBeNull()
    expect(canStretchAtlas(plan.slices, 644, 56, density)).toBe(true)
    expect(canStretchAtlas(plan.slices, 641, 56, density)).toBe(Number.isInteger(density))
    expect(canStretchAtlas(plan.slices, 644, 57, density)).toBe(false)
    expect(canStretchAtlas(plan.slices, 62, 56, density)).toBe(false)
    expect(canStretchAtlas({ ...plan.slices, analytical: false }, 644, 56, density)).toBe(false)
    const resized = { ...card, density, width: 644 }
    const fresh = analyticalGlassLensSlicePlan(resized)
    expect(bakeGlassLensMapsRaw(resized, fresh?.axes)).toEqual(
      bakeGlassLensMapsRaw({ ...card, density }, plan.axes),
    )
  }
})

test('cache preserves grid dimensions, orientation, optical identity and slot cancellation', async () => {
  let jobs = 0
  const b = createGlassLensBaker({
    async fallback(i) {
      await Promise.resolve()
      jobs++
      return {
        width: Math.round(i.width * i.density),
        height: Math.round(i.height * i.density),
        displacement: new Blob(['map']),
        displacementY: null,
        light: null,
        shade: null,
        lightMax: 0,
        shadeMax: 0,
        maxOffset: 1,
        shadowShade: false,
      }
    },
  })
  try {
    const a = await b.bake('x', { ...card, width: 45.249 })
    const c = await b.bake('x', { ...card, width: 45.251 })
    expect([a?.width, c?.width]).toEqual([90, 91])
    expect(
      await b.bake('other', { ...card, width: 45.249, params: { ...card.params, frost: 9 } }),
    ).toBe(a)
    expect(jobs).toBe(2)
    const orientation = { rotation: 0.0001, mirrored: false }
    const pending = b.bake('job', { ...card, orientation })
    orientation.rotation = 0.0002
    const previous = await pending
    expect(await b.bake('job', { ...card, orientation })).not.toBe(previous)
    const old = b.bake('y', card)
    const current = b.bake('y', { ...card, width: 42 })
    expect(await old).toBeNull()
    expect((await current)?.width).toBe(84)
  } finally {
    b.dispose()
  }
  expect(await b.bake('x', card)).toBeNull()
})

test('cache hits bypass a busy baker, and deferred hits do not block new work', async () => {
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  const jobs: number[] = []
  const b = createGlassLensBaker({
    async safariFallback({ width, height }) {
      jobs.push(width)
      if (width === 300) await hold
      return { width, height, light: null, bevelBg: null, bevelMask: null }
    },
  })
  try {
    const first = await b.bakeSafari('first', card)
    const slow = b.bakeSafari('slow', { ...card, width: 300 })
    // A microtask checkpoint lets hits settle while the encode is still held.
    let hits = 0
    const reads = Array.from({ length: 4 }, (_, i) =>
      b.bakeSafari(String(i), card).then((result) => {
        if (result === first) hits++
      }),
    )
    await Promise.resolve()
    await Promise.resolve()
    expect(jobs).toEqual([card.width, 300])
    expect(hits).toBe(4)
    const superseded = b.bakeSafari('reuse', card)
    const cancelled = b.bakeSafari('cancel', card)
    b.cancel('cancel')
    const deferred = b.bakeSafari('deferred', card)
    const cold = b.bakeSafari('reuse', { ...card, width: 400 })
    release()
    await Promise.all([...reads, slow])
    expect(await superseded).toBeNull()
    expect(await cancelled).toBeNull()
    expect((await cold)?.width).toBe(400)
    expect(jobs).toEqual([card.width, 300, 400])
    // Still before the next task. Disposing must settle the deferred read.
    b.dispose()
    expect(await deferred).toBeNull()
  } finally {
    release()
    b.dispose()
  }
})

test('a burst of cache hits drains across tasks without losing slots', async () => {
  let jobs = 0
  const b = createGlassLensBaker({
    safariFallback({ width, height }) {
      jobs++
      return Promise.resolve({ width, height, light: null, bevelBg: null, bevelMask: null })
    },
  })
  try {
    const first = await b.bakeSafari('seed', card)
    const reads = Array.from({ length: 17 }, (_, i) => b.bakeSafari(String(i), card))
    for (const result of await Promise.all(reads)) expect(result).toBe(first)
    expect(jobs).toBe(1)
  } finally {
    b.dispose()
  }
})

test('cooperative and synchronous inner shadows agree and honor cancellation', async () => {
  const input: GlassLensFieldInput = {
    ...card,
    width: 120,
    density: 1.25,
    innerShadows: [
      {
        mode: 'plus-lighter',
        amount: [0.2, 0.1, 0.4],
        blur: 0.5,
        spread: 1,
        offsetX: 0,
        offsetY: 2,
      },
    ],
  }
  expect(await bakeGlassLensMapsRawCooperatively(input)).toEqual(bakeGlassLensMapsRaw(input))
  const abort = new AbortController()
  abort.abort()
  await expect(bakeGlassLensMapsRawCooperatively(input, abort.signal)).rejects.toThrow()
})

test('the fallback rim is independent of inactive bevel depth', () => {
  const params = { ...card.params, refraction: 0 }
  const first = bakeGlassLensSafariMapsRaw({ ...card, params })
  expect(first.light).not.toBeNull()
  expect(first.bevelMask).toBeNull()
  expect(first).toEqual(bakeGlassLensSafariMapsRaw({ ...card, params: { ...params, depth: 1 } }))
})

test('straight SVG edges agree with full per-pixel sampling on both axes', () => {
  for (const density of [1, 1.25, 1.5, 2, 3]) {
    for (const cornerShape of ['round', 'bevel', 'squircle'] as const) {
      const input = { ...card, width: 184.25, height: 100.5, cornerShape, density }
      const fullWidth = Math.round(input.width * density)
      const fullHeight = Math.round(input.height * density)
      // Supplying explicit axes bypasses repetition and evaluates every pixel.
      const scalar = bakeGlassLensMapsRaw(input, {
        fullWidth,
        fullHeight,
        xs: Int32Array.from({ length: fullWidth }, (_, i) => i),
        ys: Int32Array.from({ length: fullHeight }, (_, i) => i),
      })
      expect(bakeGlassLensMapsRaw(input)).toEqual(scalar)
    }
  }
})

test('overlay map edges match a compact per-pixel reference and cooperative baking', async () => {
  const input = {
    ...card,
    width: 50,
    height: 50,
    corners: { topLeft: 24, topRight: 24, bottomLeft: 24, bottomRight: 24 },
  }
  // The small source has no repeating run. Expand only its two straight center strips.
  const source = bakeGlassLensSafariMapsRaw(input)
  const larger = { ...input, width: 174, height: 95 }
  const actual = bakeGlassLensSafariMapsRaw(larger)
  const index = (i: number, length: number) => (i < 50 ? i : Math.max(50, 100 - length + i))
  for (const key of ['light', 'bevelMask', 'bevelBg'] as const) {
    const layer = source[key]
    if (!layer) throw new Error('Missing reference layer')
    const reference = new Uint32Array(layer.buffer)
    const expected = Uint32Array.from({ length: actual.width * actual.height }, (_, i) => {
      const x = index(i % actual.width, actual.width)
      const y = index(Math.floor(i / actual.width), actual.height)
      return reference[y * source.width + x] ?? 0
    })
    expect(actual[key]).toEqual(new Uint8ClampedArray(expected.buffer))
  }
  expect(await bakeGlassLensSafariMapsRawCooperatively(larger)).toEqual(actual)
  const abort = new AbortController()
  abort.abort()
  await expect(bakeGlassLensSafariMapsRawCooperatively(larger, abort.signal)).rejects.toThrow()
})
