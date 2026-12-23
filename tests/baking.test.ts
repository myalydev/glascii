import { expect, test } from 'bun:test'
import {
  analyticalGlassLensSlicePlan,
  bakeGlassLensMapsRaw,
  bakeGlassLensMapsRawCooperatively,
  createGlassLensBaker,
  GLASS_PRESETS,
  type GlassLensFieldInput,
} from '../src/core/index.js'
import { buildBackdropMarkup } from '../src/core/backdropMarkup.js'
import { canStretchAtlas, glassLensSlicePieces, glassLensSlicedImage } from '../src/core/pieces.js'
import { roundKey } from '../src/core/roundResize.js'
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

test('radial reuse excludes non-circular corners and position-dependent optics', () => {
  const pill = { ...card, lens: card.params }
  const key = roundKey(pill)
  expect(key).not.toBeNull()
  const larger = {
    ...pill,
    height: 164,
    corners: { topLeft: 82, topRight: 82, bottomLeft: 82, bottomRight: 82 },
  }
  expect(roundKey(larger)).toBe(key)
  expect(roundKey({ ...larger, lens: { ...pill.lens, depth: 35 } })).not.toBe(key)
  expect(roundKey({ ...pill, cornerShape: 'squircle' })).toBeNull()
  expect(roundKey({ ...pill, corners: { ...pill.corners, topLeft: 27 } })).toBeNull()
  expect(roundKey({ ...pill, ellipse: true })).toBeNull()
  expect(roundKey({ ...pill, lens: { ...pill.lens, splay: 0.1 } })).toBeNull()
})

test('capsule projections cover the box once with uniformly scaled end caps', () => {
  const plan = analyticalGlassLensSlicePlan(card)
  if (!plan) throw new Error('Expected a packed pill')
  for (const source of [
    plan.slices,
    {
      width: 820,
      height: 520,
      bakedWidth: 410,
      bakedHeight: 260,
      atlasWidth: 820,
      atlasHeight: 520,
      rows: null,
      columns: null,
    },
    {
      width: 185,
      height: 185,
      bakedWidth: 92,
      bakedHeight: 92,
      atlasWidth: 185,
      atlasHeight: 185,
      rows: null,
      columns: null,
    },
  ]) {
    for (const [width, height] of [
      [410, 80],
      [410, 261],
      [163, 327],
      [155, 155],
    ] as const) {
      const pieces = glassLensSlicePieces(
        { x: 0, y: 0, width, height },
        { ...source, analytical: false, capsule: true },
      )
      const first = pieces[0]
      const last = pieces.at(-1)
      if (!first || !last) throw new Error('Missing end caps')
      const pitch = Math.min(width, height) / Math.min(source.width, source.height)
      expect(first.image.width / source.atlasWidth).toBeCloseTo(pitch, 5)
      expect(first.image.height / source.atlasHeight).toBeCloseTo(pitch, 5)
      expect(first.image.x).toBeCloseTo(source.columns ? -2 * pitch : 0, 3)
      expect(last.image.x + last.image.width).toBeCloseTo(width, 3)
      expect(last.image.y + last.image.height).toBeCloseTo(height, 3)
      expect(pieces.reduce((sum, { crop }) => sum + crop.width * crop.height, 0)).toBe(
        width * height,
      )
      for (const { crop } of pieces) {
        expect(crop.width).toBeGreaterThan(0)
        expect(crop.height).toBeGreaterThan(0)
      }
    }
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
    const plain = await b.bake('plain', card, { slice: true })
    const compact = { ...card, displacementStrips: true }
    const strips = await b.bake('strips', compact, { slice: true })
    expect(strips).not.toBe(plain)
    expect(await b.bake('again', compact, { slice: true })).toBe(strips)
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

const uniformCorners = (r: number) => ({ topLeft: r, topRight: r, bottomLeft: r, bottomRight: r })

const sliceCrops = /<feOffset [^>]+\/>/g
const stripMarkers = /data-glascii-strip=/g

test('card displacement strips retain the exact atlas crops and sampling pitch', () => {
  const box = { width: 376, height: 222, x: 0, y: 0 }
  const params = GLASS_PRESETS.prism.params
  const input = { ...box, corners: uniformCorners(34), params, density: 2 }
  const plan = analyticalGlassLensSlicePlan(input)
  if (!plan) throw new Error('Expected a sliced card')
  const { axes, slices } = plan
  expect(axes.xs[0]).toBe(axes.xs[1])
  expect(axes.ys[0]).toBe(axes.ys[1])
  const plain = glassLensSlicedImage('atlas', box, slices, 'bendX')
  const fast = glassLensSlicedImage('atlas', box, slices, 'bendX', ['column', 'row', 'center'])
  expect(fast.match(sliceCrops)).toEqual(plain.match(sliceCrops))
  expect(fast.match(stripMarkers)).toHaveLength(5)
  expect(fast).toContain(
    'href="column" data-glascii-strip="x" x="36.5" y="-1" width="303" height="74"',
  )
  expect(fast).toContain(
    'href="row" data-glascii-strip="y" x="-1" y="36.5" width="74" height="149"',
  )
  expect(fast).toContain(
    'href="center" data-glascii-strip="xy" x="36.5" y="36.5" width="303" height="149"',
  )
  expect(plain).not.toContain('data-glascii-strip')
})

const displacementPasses = /<feDisplacementMap [^>]+\/>/g
const displacementScales = /scale="[^"]+"/g

function inlineCard(opaqueBackdrop: boolean, frost = 0) {
  return buildBackdropMarkup({
    filterId: 'card',
    clipId: 'clip',
    ellipse: false,
    box: { width: 221, height: 130, corners: uniformCorners(26) },
    maps: {
      displacementHref: 'x',
      displacementYHref: 'y',
      lightHref: 'light',
      shadeHref: 'shade',
      maxOffset: 18,
      lightMax: 0.95,
      shadeMax: 0.05,
    },
    lens: { dispersion: GLASS_PRESETS.prism.params.dispersion, frost },
    motion: null,
    tint: null,
    saturation: 1.24,
    preserveGradients: true,
    opaqueBackdrop,
    bgRect: { x: -130, y: -300, width: 900, height: 600 },
    overlayRect: { x: -70, y: -300, width: 400, height: 600 },
    scene: null,
  }).markup
}

test('the opaque card keeps full photo margins, all five samples, light and shade', () => {
  const fast = inlineCard(true)
  const original = inlineCard(false)
  expect(fast).toContain('x="-20" y="-20" width="261" height="170"')
  expect(fast).toContain('x="-130" y="-300" width="900" height="600"')
  expect(fast.match(displacementScales)).toEqual(original.match(displacementScales))
  const samples = fast.match(displacementPasses) ?? []
  expect(samples).toHaveLength(5)
  for (const tap of samples) expect(tap).toContain('x="0" y="0" width="221" height="130"')
  expect(fast).not.toContain('avgAlpha')
  expect(fast).toContain('in2="lightRaw"')
  expect(fast).toContain('result="shaded"')
  expect(fast).toContain('type="saturate" values="1.24"')
})

test('unknown wallpaper alpha and blurred images retain coverage and highlight masks', () => {
  for (const svg of [inlineCard(false), inlineCard(true, 14)]) {
    expect(svg).toContain('result="avgAlpha"')
    expect(svg).toContain('result="lightMask"')
    expect(svg).toContain('result="rgbOpaque"')
  }
  expect(inlineCard(true, 14)).toContain('feGaussianBlur')
})
