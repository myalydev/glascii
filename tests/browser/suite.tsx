import { createRef, StrictMode, type CSSProperties, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Glass } from '../../src/react.js'
import { createGlassLensBaker, mountGlassLens } from '../../src/browser.js'
import type { GlassLensBaker } from '../../src/core/glassLensBakeQueue.js'

declare global {
  interface Window {
    __glasciiScreenshot: (clip: {
      x: number
      y: number
      width: number
      height: number
    }) => Promise<string>
  }
}

async function capturePixels(clip: { x: number; y: number; width: number; height: number }) {
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )
  const b64 = await window.__glasciiScreenshot(clip)
  const img = new Image()
  img.src = `data:image/png;base64,${b64}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = clip.width
  canvas.height = clip.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('missing 2d context')
  ctx.drawImage(img, 0, 0, clip.width, clip.height)
  const { data } = ctx.getImageData(0, 0, clip.width, clip.height)
  return {
    data,
    at(x: number, y: number): [number, number, number] {
      const o = (y * clip.width + x) * 4
      return [data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0]
    },
  }
}

function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason)
}

async function until(predicate: () => unknown) {
  const start = performance.now()
  while (!predicate()) {
    if (performance.now() - start > 5000) throw new Error(`Timed out: ${predicate}`)
    await new Promise((resolve) => setTimeout(resolve, 16))
  }
}

function checkReactRefs() {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const events: string[] = []
  const callback = (node: HTMLButtonElement | null) => {
    events.push(node ? 'attach' : 'null')
    return () => {
      events.push('cleanup')
    }
  }
  const object = createRef<HTMLButtonElement>()
  const legacy = (node: HTMLButtonElement | null) => {
    events.push(node ? 'legacy attach' : 'legacy null')
  }
  const show = (ref: Ref<HTMLButtonElement>) =>
    flushSync(() => root.render(<Glass as="button" lensDisabled ref={ref} />))
  show(callback)
  show(object)
  check(object.current === container.firstElementChild, 'object ref missed the host')
  show(legacy)
  check(object.current === null, 'replaced object ref still held the host')
  show(callback)
  root.unmount()
  container.remove()
  check(
    events.join() === 'attach,cleanup,legacy attach,legacy null,attach,cleanup',
    `unexpected ref lifecycle: ${events.join()}`,
  )
}

async function checkReactCorners() {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const base = createGlassLensBaker()
  let topLeft = -1
  const baker: GlassLensBaker = {
    ...base,
    bake(...args) {
      topLeft = args[1].corners.topLeft
      return base.bake(...args)
    },
  }
  const show = (style: CSSProperties) =>
    root.render(<Glass renderer="svg" baker={baker} style={{ width: 160, height: 80, ...style }} />)
  show({ borderRadius: 4 })
  await until(() => topLeft === 4 && document.querySelector('filter'))
  show({ borderRadius: 32 })
  await until(() => topLeft === 32)
  show({ borderTopLeftRadius: 12 })
  await until(() => topLeft === 12)
  show({ borderTopLeftRadius: 8 })
  await until(() => topLeft === 8)
  show({})
  await until(() => topLeft === 0)
  root.unmount()
  container.remove()
  base.dispose()
}

// Playwright ships a newer WebKit than some versions of Safari.
async function withLegacyCanvas(run: () => Promise<void>) {
  const proto = CanvasRenderingContext2D.prototype
  const kerning = Object.getOwnPropertyDescriptor(proto, 'fontKerning')
  const getContext = HTMLCanvasElement.prototype.getContext
  try {
    Reflect.deleteProperty(proto, 'fontKerning')
    HTMLCanvasElement.prototype.getContext = new Proxy(getContext, {
      apply(target, receiver, args) {
        if (args[1]?.colorSpace === 'srgb-linear') throw new TypeError('Unsupported color space')
        return Reflect.apply(target, receiver, args)
      },
    })
    await run()
  } finally {
    HTMLCanvasElement.prototype.getContext = getContext
    if (kerning) Object.defineProperty(proto, 'fontKerning', kerning)
  }
}

async function checkMovingBackdrop() {
  const plate = new Image()
  const pattern = document.createElement('canvas')
  pattern.width = 360
  pattern.height = 200
  const ctx = pattern.getContext('2d')
  check(ctx, 'missing test canvas')
  ctx.fillStyle = '#222'
  ctx.fillRect(0, 0, 360, 200)
  ctx.fillStyle = '#eee'
  for (let x = 0; x < 360; x += 14) ctx.fillRect(x, 0, 7, 200)
  plate.src = pattern.toDataURL()
  await plate.decode()
  plate.style.cssText = 'position:fixed;inset:0;width:360px;height:200px;opacity:0'
  const el = document.createElement('div')
  el.style.cssText = 'position:fixed;left:80px;top:60px;width:160px;height:80px;cursor:grab'
  document.body.append(plate, el)
  const lens = mountGlassLens(el, { preset: 'prism', renderer: 'backdrop', backdrop: plate })
  const canvas = () => el.querySelector('canvas')
  const move = (x: number) => {
    el.style.transform = `translateX(${x}px)`
    lens.syncBackdrop()
  }
  try {
    await lens.refresh()
    await new Promise((resolve) => setTimeout(resolve, 250))
    const svg = el.querySelector('svg')
    const group = el.querySelector<SVGGElement>('g[filter]')
    check(svg && group && !canvas(), 'motion renderer mounted before movement')
    el.dispatchEvent(new PointerEvent('pointermove', { buttons: 1 }))
    lens.syncBackdrop()
    if (navigator.userAgent.includes('AppleWebKit') && !navigator.userAgent.includes('Chrome')) {
      const frame = canvas()
      check(frame && group.style.opacity === '0', 'WebKit did not project the moving backdrop')
      check(
        frame.style.clipPath.includes(`#${el.querySelector('clipPath')?.id}`),
        'motion lost the native lens clip',
      )
      const dst = frame.getContext('2d')
      check(dst, 'missing projection context')
      const row = () => dst.getImageData(0, 40, 160, 1).data
      const before = row()
      check(
        before.some((value, i) => i % 4 === 0 && Math.abs(value - (before[i + 2] ?? value)) > 30),
        'lost prism separation',
      )
      move(7)
      check(
        canvas() === frame && Math.abs((row()[320] ?? 0) - (before[320] ?? 0)) > 100,
        'stale projection',
      )
      await until(() => !canvas())
      check(
        el.querySelector('svg') === svg && !group.style.filter && !group.style.opacity,
        'failed to restore the original filter',
      )
      move(15)
      check(canvas() === frame, 'draggable lens discarded its prepared projection')
      lens.setMotion('lens')
      check(!canvas(), 'an explicit motion tier retained the projection')
      lens.setMotion(null)
      move(19)
      check(canvas(), 'full quality did not resume')
      move(-78)
      check(!canvas(), 'the photo no longer covers the lens margin')
      move(6)
      lens.update({
        backdropScene: {
          renderMarkup: () =>
            '<text x="40" y="44" textLength="80" lengthAdjust="spacingAndGlyphs" style="white-space:pre;font:22px Arial" fill="red">Type AV</text>',
          sync: () => {},
        },
      })
      await lens.refresh()
      move(9)
      const label = el.querySelector('text')
      check(label && canvas(), 'plain single-line text did not move with the plate')
      for (const spacing of ['', '-1px']) {
        label.style.letterSpacing = spacing
        label.style.fontKerning = spacing ? 'normal' : 'auto'
        const clip = { x: 119, y: 80, width: 100, height: 40 }
        const drag = () => {
          el.dispatchEvent(new PointerEvent('pointermove', { buttons: 1 }))
          lens.syncBackdrop()
        }
        drag()
        const hold = setInterval(drag, 16)
        try {
          const moving = await capturePixels(clip)
          check(canvas(), 'projection settled before the screenshot')
          clearInterval(hold)
          await until(() => !canvas())
          const still = await capturePixels(clip)
          const ink = (data: Uint8ClampedArray, i: number) =>
            (data[i] ?? 0) - (data[i + 1] ?? 0) > 100
          let changed = 0
          let letters = 0
          for (let i = 0; i < still.data.length; i += 4) {
            if (ink(still.data, i)) letters++
            if (ink(still.data, i) !== ink(moving.data, i)) changed++
          }
          check(
            letters > 100 && changed < letters * 0.1,
            `text shifted on release with ${spacing || 'default spacing'}`,
          )
        } finally {
          clearInterval(hold)
        }
      }
      label.style.letterSpacing = ''
      label.style.fontKerning = ''
      // Scrolling can produce two identical positions at a direction change.
      move(10)
      const scrolling = canvas()
      lens.syncBackdrop()
      check(scrolling && canvas() === scrolling, 'a repeated scroll position interrupted motion')
      label.style.setProperty('baseline-shift', '14px')
      lens.syncBackdrop()
      check(!canvas(), 'a CSS baseline shift must retain the SVG glyph positions')
      label.style.removeProperty('baseline-shift')
      lens.syncBackdrop()
      check(canvas() === scrolling, 'a stationary scene update did not restore motion')
      const sync = setInterval(() => lens.syncBackdrop(), 16)
      try {
        await until(() => !canvas())
        lens.syncBackdrop()
        check(!canvas(), 'stationary sync restarted motion after settling')
      } finally {
        clearInterval(sync)
      }
      label.setAttribute('transform', 'rotate(12)')
      move(11)
      check(!canvas() && el.querySelector('text') === label, 'transformed text lost its SVG')
      label.removeAttribute('transform')
      label.textContent = 'Café'
      move(12)
      check(!canvas(), 'shaped text must keep the SVG renderer')
      label.textContent = 'Type AV'
      move(13)
      check(canvas(), 'a temporary text change disabled motion for subsequent frames')
      await withLegacyCanvas(async () => {
        const overlay = document.createElement('canvas')
        const blue = overlay.getContext('2d')
        check(blue, 'missing overlay context')
        blue.fillStyle = 'blue'
        blue.fillRect(0, 0, overlay.width, overlay.height)
        const image = new Image()
        image.src = overlay.toDataURL()
        await image.decode()
        lens.update({ backdropOverlay: { href: image.src, bounds: plate } })
        await lens.refresh()
        const text = el.querySelector('text')
        check(text, 'missing text on overlay')
        text.style.letterSpacing = '-1px'
        move(15)
        const pixels = canvas()?.getContext('2d')?.getImageData(30, 20, 100, 40).data
        check(pixels, 'legacy WebKit did not project text and overlay')
        check((pixels[2] ?? 0) > 200, `sRGB canvas lost the overlay: ${pixels.slice(0, 4)}`)
        check(pixels.some((v, i) => i % 4 === 0 && v > 200), 'sRGB canvas lost the text')
      })
      lens.update({ backdropScene: null, backdropOverlay: null, frost: 2 })
      await lens.refresh()
      move(14)
      check(!canvas() && el.querySelector('feGaussianBlur'), 'motion removed the native frost')
      lens.update({ frost: 0 })
      await lens.refresh()
      move(15)
      check(canvas(), 'projection did not return after clearing frost')
      ctx.clearRect(282, 0, 78, 200)
      plate.src = pattern.toDataURL()
      await plate.decode()
      await lens.refresh()
      move(60)
      check(!canvas(), 'transparent pixels in the lens must use SVG')
      move(-10)
      check(canvas(), 'moving back over opaque pixels did not restore projection')
    } else {
      move(7)
      check(!canvas(), 'unexpected projection outside WebKit')
    }

    ctx.clearRect(0, 0, 360, 200)
    plate.src = pattern.toDataURL()
    await plate.decode()
    await lens.refresh()
    move(5)
    check(!canvas(), 'transparent photo lost its SVG coverage path')
  } finally {
    lens.dispose()
    plate.remove()
    el.remove()
  }
}

async function checkAuditRegressions(image: HTMLImageElement) {
  const prevMargin = document.body.style.margin
  const prevBg = document.body.style.background
  document.body.style.margin = '0'
  document.body.style.background = '#ffffff'
  const stage = document.createElement('div')
  stage.style.cssText = 'position:fixed;inset:0;background:#ffffff;z-index:9999'
  const img = document.createElement('img')
  img.style.cssText = 'position:absolute;left:0;top:0;width:256px;height:128px;opacity:0'
  const el = document.createElement('div')
  el.style.cssText = 'position:absolute;left:0;top:0;width:256px;height:128px'
  stage.append(img, el)
  document.body.append(stage)

  try {
    // 01: Scene-only preserveGradients uses 5-tap full-intensity outerRed mixing without a backdrop <img>.
    const gradientScene = {
      renderMarkup: () =>
        '<defs><linearGradient id="g-ramp" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#040404"/><stop offset="100%" stop-color="#444444"/></linearGradient></defs><rect width="256" height="128" fill="url(#g-ramp)"/>',
      sync() {},
    }
    const sceneLens = mountGlassLens(el, {
      renderer: 'backdrop',
      preset: 'prism',
      tint: null,
      lightIntensity: 0,
      density: 1,
      backdropScene: gradientScene,
    })
    await sceneLens.refresh()
    check(
      Boolean(el.querySelector('filter [result="outerRed"]')),
      'scene-only lens missed full-intensity gradient blending',
    )
    sceneLens.update({ preserveGradients: false })
    await until(() => Boolean(el.querySelector('filter [result="m4"]')))
    sceneLens.update({ preserveGradients: undefined })
    await until(() => Boolean(el.querySelector('filter [result="outerRed"]')))
    sceneLens.dispose()

    // 02a: Uniform 50%-transparent scene keeps identical center opacity across 1, 3, and 5 taps.
    const halfBlueScene = {
      renderMarkup: () => '<rect width="256" height="128" fill="#1070df" fill-opacity="0.5"/>',
      sync() {},
    }
    const alphaLens = mountGlassLens(el, {
      renderer: 'backdrop',
      preset: 'prism',
      dispersion: 0,
      tint: null,
      lightIntensity: 0,
      density: 1,
      backdropScene: halfBlueScene,
    })
    await alphaLens.refresh()
    const oneTap = (await capturePixels({ x: 0, y: 0, width: 256, height: 128 })).at(128, 64)
    check(oneTap[0] > 120 && oneTap[2] > 220, `unexpected 1-tap translucent center: ${oneTap}`)
    for (const [disp, preserve] of [
      [0.2, true],
      [0.95, true],
      [0.95, false],
    ] as const) {
      alphaLens.update({ dispersion: disp, preserveGradients: preserve })
      await alphaLens.refresh()
      const sample = (await capturePixels({ x: 0, y: 0, width: 256, height: 128 })).at(128, 64)
      for (const ch of [0, 1, 2] as const) {
        check(
          Math.abs(sample[ch] - oneTap[ch]) <= 3,
          `translucent scene darkened at dispersion=${disp} preserve=${preserve}: ${sample} vs ${oneTap}`,
        )
      }
    }
    alphaLens.dispose()

    // 02b: Translucent backdrop image also preserves center opacity across 1, 3, and 5 taps.
    const alphaPng = document.createElement('canvas')
    alphaPng.width = 64
    alphaPng.height = 64
    const alphaCtx = alphaPng.getContext('2d')
    if (alphaCtx) {
      alphaCtx.fillStyle = 'rgba(16, 112, 223, 0.5)'
      alphaCtx.fillRect(0, 0, 64, 64)
    }
    img.src = alphaPng.toDataURL('image/png')
    await img.decode()
    const alphaImgLens = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: img,
      preset: 'prism',
      dispersion: 0,
      tint: null,
      lightIntensity: 0,
      density: 1,
    })
    await alphaImgLens.refresh()
    const imgOneTap = (await capturePixels({ x: 0, y: 0, width: 256, height: 128 })).at(128, 64)
    for (const disp of [0.2, 0.95]) {
      alphaImgLens.update({ dispersion: disp })
      await alphaImgLens.refresh()
      const sample = (await capturePixels({ x: 0, y: 0, width: 256, height: 128 })).at(128, 64)
      for (const ch of [0, 1, 2] as const) {
        check(
          Math.abs(sample[ch] - imgOneTap[ch]) <= 3,
          `translucent photo darkened at dispersion=${disp}: ${sample} vs ${imgOneTap}`,
        )
      }
    }
    alphaImgLens.dispose()

    // 02c: Sparse scene with default prism rim lighting keeps unlit transparent center clear (#ffffff).
    const sparseLens = mountGlassLens(el, {
      renderer: 'backdrop',
      preset: 'prism',
      tint: null,
      lightIntensity: 0.95,
      density: 1,
      backdropScene: {
        renderMarkup: () => '<rect x="12" y="12" width="24" height="24" fill="#008000"/>',
        sync() {},
      },
    })
    await sparseLens.refresh()
    const sparseCenter = (await capturePixels({ x: 0, y: 0, width: 256, height: 128 })).at(128, 64)
    check(
      sparseCenter.every((c) => c >= 252),
      `rim light darkened unlit transparent interior: ${sparseCenter}`,
    )
    sparseLens.dispose()

    // 03: Superseded pending bake cannot install after a newer throwing scene update.
    let releaseDelayed = () => {}
    let delayedStarted = () => {}
    const delayedGate = new Promise<void>((resolve) => {
      releaseDelayed = resolve
    })
    const startedPromise = new Promise<void>((resolve) => {
      delayedStarted = resolve
    })
    const baseBaker = createGlassLensBaker()
    const nonCancellingBaker: GlassLensBaker = {
      ...baseBaker,
      async bake(slot, input, options) {
        if (input.params.depth === 40) {
          delayedStarted()
          await delayedGate
        }
        return await baseBaker.bake(slot, input, options)
      },
      cancel() {},
    }
    const raceErrors: unknown[] = []
    const raceLens = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: image,
      preset: 'prism',
      depth: 30,
      density: 1,
      baker: nonCancellingBaker,
      onBakeError: (err) => raceErrors.push(err),
    })
    await raceLens.refresh()
    const readScale = () =>
      el.querySelector('feDisplacementMap[result="t2"]')?.getAttribute('scale')
    const baseScale = readScale()
    raceLens.update({ depth: 40 })
    await startedPromise
    raceLens.update({
      depth: 30,
      backdropScene: {
        renderMarkup: () => '<rect width="8" height="8"/>',
        sync() {
          throw new Error('newer scene failure')
        },
      },
    })
    await until(() => raceErrors.length === 1)
    releaseDelayed()
    await new Promise<void>((resolve) => setTimeout(resolve, 120))
    check(
      readScale() === baseScale,
      `superseded pending bake overwrote installed lens: ${readScale()} vs ${baseScale}`,
    )
    raceLens.dispose()
    baseBaker.dispose()

    // 04: Transactional rollback across clipPath, frost, saturation, preserveGradients, backdrop, and overlay.
    let shouldThrow = false
    let installedSvg: SVGSVGElement | null = null
    const txErrors: unknown[] = []
    const txScene = {
      renderMarkup: () => '<rect width="12" height="12" fill="green"/>',
      sync(group: SVGGElement) {
        if (shouldThrow && group.ownerSVGElement !== installedSvg) {
          throw new Error('transactional sync failure')
        }
      },
    }
    const txLens = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: image,
      backdropScene: txScene,
      preset: 'prism',
      radius: 4,
      density: 1,
      onBakeError: (err) => txErrors.push(err),
    })
    await txLens.refresh()
    installedSvg = el.querySelector('svg')
    const layer = () => el.querySelector<HTMLElement>('[data-glascii-backdrop]')
    const initialClip = layer()?.style.clipPath
    shouldThrow = true
    txLens.update({ radius: 56 })
    await until(() => txErrors.length === 1)
    check(
      layer()?.style.clipPath === initialClip && el.querySelector('svg') === installedSvg,
      `failed radius update leaked outer clipPath: ${layer()?.style.clipPath}`,
    )
    shouldThrow = false
    txLens.update({ radius: 4 })

    shouldThrow = true
    txLens.update({ frost: 10 })
    await until(() => txErrors.length === 2)
    check(!el.querySelector('feGaussianBlur'), 'failed frost update mutated active filter')
    shouldThrow = false
    txLens.update({ frost: 10 })
    await until(() => el.querySelector('feGaussianBlur')?.getAttribute('stdDeviation') === '4.2')

    installedSvg = el.querySelector('svg')
    shouldThrow = true
    txLens.update({ saturation: 1.5 })
    await until(() => txErrors.length === 3)
    check(!el.querySelector('feColorMatrix[type="saturate"]'), 'failed saturation leaked')
    shouldThrow = false
    txLens.update({ saturation: 1.5 })
    await until(() => Boolean(el.querySelector('feColorMatrix[type="saturate"][values="1.5"]')))

    installedSvg = el.querySelector('svg')
    shouldThrow = true
    txLens.update({ preserveGradients: false })
    await until(() => txErrors.length === 4)
    check(
      el.querySelector('svg') === installedSvg &&
        Boolean(el.querySelector('feImage[data-glascii-img]')),
      'failed preserveGradients toggle destroyed installed SVG',
    )
    shouldThrow = false
    txLens.update({ preserveGradients: false })
    await until(() => Boolean(el.querySelector('image[data-glascii-img]')))

    installedSvg = el.querySelector('svg')
    shouldThrow = true
    txLens.update({ backdropOverlay: { href: image.src } })
    await until(() => txErrors.length === 5)
    check(!el.querySelector('[data-glascii-overlay]'), 'failed overlay update leaked')
    shouldThrow = false
    txLens.update({ backdropOverlay: { href: image.src } })
    await until(() => Boolean(el.querySelector('[data-glascii-overlay]')))
    txLens.dispose()

    // 04b: Combined option updates commit or roll back atomically in a single SVG reconstruction.
    let failCombined = false
    let combinedSyncs = 0
    const readCombinedSyncs = () => combinedSyncs
    const combinedErrors: unknown[] = []
    const combinedLens = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: image,
      preset: 'prism',
      density: 1,
      backdropScene: {
        renderMarkup: () => '<rect width="8" height="8" fill="green"/>',
        sync(group) {
          combinedSyncs++
          if (
            failCombined &&
            group.ownerSVGElement?.querySelector('feColorMatrix[type="saturate"]')
          ) {
            throw new Error('saturation sync failure')
          }
        },
      },
      onBakeError: (err) => combinedErrors.push(err),
    })
    await combinedLens.refresh()
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
    const fiveTapSvg = el.querySelector('svg')
    check(
      el.querySelectorAll('feDisplacementMap').length === 5,
      'expected 5-tap prism baseline before combined rollback test',
    )
    failCombined = true
    combinedSyncs = 0
    combinedLens.update({ motion: 'refraction', saturation: 1.5 })
    await until(() => combinedErrors.length === 1)
    check(
      readCombinedSyncs() === 1 &&
        el.querySelector('svg') === fiveTapSvg &&
        el.querySelectorAll('feDisplacementMap').length === 5 &&
        !el.querySelector('feColorMatrix[type="saturate"]'),
      `combined update partially committed: syncs=${combinedSyncs} taps=${el.querySelectorAll('feDisplacementMap').length}`,
    )
    failCombined = false
    combinedLens.update({ motion: 'refraction', saturation: 1.5 })
    await until(
      () =>
        el.querySelectorAll('feDisplacementMap').length === 1 &&
        Boolean(el.querySelector('feColorMatrix[type="saturate"][values="1.5"]')),
    )
    check(readCombinedSyncs() === 2, `unexpected sync count after combined retry: ${combinedSyncs}`)

    // Both calls run before the depth bake resolves. Only the candidate may see the new optics.
    combinedLens.update({ motion: null, saturation: 1 })
    const beforeBake = el.querySelector('svg')
    const depthUpdate = { depth: 40, motion: 'refraction', saturation: 1.5 } as const
    combinedSyncs = 0
    combinedLens.update(depthUpdate)
    combinedLens.update(depthUpdate)
    failCombined = true
    await until(() => combinedErrors.length === 2)
    check(
      readCombinedSyncs() === 1 &&
        el.querySelector('svg') === beforeBake &&
        el.querySelectorAll('feDisplacementMap').length === 5 &&
        !el.querySelector('feColorMatrix[type="saturate"]'),
      'duplicate pending update changed the installed lens before the failed bake rolled back',
    )
    failCombined = false
    combinedLens.update(depthUpdate)
    combinedLens.update({ saturation: 1.25 })
    await until(() => Boolean(el.querySelector('feColorMatrix[type="saturate"][values="1.25"]')))
    check(
      readCombinedSyncs() === 2 && el.querySelectorAll('feDisplacementMap').length === 1,
      'pending retry should apply the latest options in one scene sync',
    )
    combinedLens.dispose()

    // 04c: Bounds-only overlay updates roll back coordinates and overlay reference on failure while keeping fast movement.
    const movedBounds = document.createElement('div')
    movedBounds.style.cssText = 'position:absolute;left:57px;top:0;width:222px;height:128px'
    stage.append(movedBounds)
    let failBounds = false
    let boundsSyncs = 0
    const readBoundsSyncs = () => boundsSyncs
    const boundsErrors: unknown[] = []
    const boundsLens = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: image,
      backdropOverlay: { href: image.src, bounds: img },
      preset: 'prism',
      density: 1,
      backdropScene: {
        renderMarkup: () => '<rect width="8" height="8"/>',
        sync() {
          boundsSyncs++
          if (failBounds) throw new Error('bounds overlay failure')
        },
      },
      onBakeError: (err) => boundsErrors.push(err),
    })
    await boundsLens.refresh()
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
    const boundsSvg = el.querySelector('svg')
    const readOverlayX = () => el.querySelector('[data-glascii-overlay]')?.getAttribute('x')
    check(readOverlayX() === '0', `unexpected initial overlay x: ${readOverlayX()}`)
    failBounds = true
    boundsSyncs = 0
    const movedOverlayUpdate = { backdropOverlay: { href: image.src, bounds: movedBounds } }
    boundsLens.update(movedOverlayUpdate)
    await until(() => boundsErrors.length === 1)
    check(
      readBoundsSyncs() === 1 && readOverlayX() === '0' && el.querySelector('svg') === boundsSvg,
      `failed bounds-only overlay update leaked x=${readOverlayX()}`,
    )
    failBounds = false
    boundsLens.update(movedOverlayUpdate)
    await until(() => readOverlayX() === '57')
    check(
      readBoundsSyncs() === 2 && el.querySelector('svg') === boundsSvg,
      `bounds-only overlay retry rebuilt SVG or missed fast sync: syncs=${boundsSyncs}`,
    )
    boundsLens.dispose()
    movedBounds.remove()

    // 05: Broken, empty, and delayed images render predictably without stale photos or broken icons.
    const emptyImg = document.createElement('img')
    stage.prepend(emptyImg)
    const emptyLens = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: emptyImg,
      preset: 'prism',
      tint: null,
      lightIntensity: 0.95,
      density: 1,
    })
    await emptyLens.refresh()
    const emptySample = (await capturePixels({ x: 0, y: 0, width: 256, height: 128 })).at(128, 64)
    check(
      emptySample.every((c) => c >= 252),
      `empty backdrop rendered dark interior: ${emptySample}`,
    )
    emptyLens.dispose()
    emptyImg.remove()

    const liveImg = document.createElement('img')
    liveImg.style.cssText = 'position:absolute;left:0;top:0;width:256px;height:128px;opacity:0'
    stage.prepend(liveImg)
    liveImg.src = '/slow-blue.svg?first'
    const slowLens = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: liveImg,
      preset: 'prism',
      tint: null,
      lightIntensity: 0,
      density: 1,
    })
    await slowLens.refresh()
    await until(() => liveImg.complete && liveImg.naturalWidth > 0)
    await until(() => Boolean(el.querySelector('feImage[data-glascii-img]')))
    const loadedSample = (await capturePixels({ x: 0, y: 0, width: 256, height: 128 })).at(128, 64)
    check(
      loadedSample[2] > 200 && loadedSample[0] < 40,
      `slow image did not render: ${loadedSample}`,
    )

    await new Promise<void>((resolve) => {
      liveImg.addEventListener('error', () => resolve(), { once: true })
      liveImg.src = `/missing.png?${Date.now()}`
    })
    slowLens.syncBackdrop()
    const brokenSample = (await capturePixels({ x: 0, y: 0, width: 256, height: 128 })).at(128, 64)
    check(
      !el.querySelector('[data-glascii-img]') && brokenSample.every((c) => c >= 252),
      `broken image left stale pixels or missing-image icon: ${brokenSample}`,
    )
    slowLens.dispose()
    liveImg.remove()

    // 06a: Imperative square ellipse: true without CSS border-radius matches explicit radius: 64.
    el.style.cssText = 'position:absolute;left:0;top:0;width:128px;height:128px'
    const ellipseOnly = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: image,
      preset: 'prism',
      ellipse: true,
      density: 1,
    })
    await ellipseOnly.refresh()
    const shotA = await capturePixels({ x: 0, y: 0, width: 128, height: 128 })
    ellipseOnly.dispose()

    const ellipseWithRadius = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: image,
      preset: 'prism',
      ellipse: true,
      radius: 64,
      density: 1,
    })
    await ellipseWithRadius.refresh()
    const shotB = await capturePixels({ x: 0, y: 0, width: 128, height: 128 })
    ellipseWithRadius.dispose()
    for (let i = 0; i < shotA.data.length; i += 4) {
      check(
        shotA.data[i] === shotB.data[i] &&
          shotA.data[i + 1] === shotB.data[i + 1] &&
          shotA.data[i + 2] === shotB.data[i + 2],
        'square ellipse: true differed from explicit circular radius',
      )
    }

    // 06b: Supported bevel and squircle corner-shapes agree with the optical field; unsupported engines fall back to round.
    if (typeof CSS !== 'undefined' && CSS.supports?.('corner-shape', 'bevel')) {
      el.style.cssText =
        'position:absolute;left:0;top:0;width:160px;height:120px;border-radius:48px;corner-shape:bevel'
      const bevelLens = mountGlassLens(el, {
        renderer: 'backdrop',
        backdrop: image,
        preset: 'prism',
        cornerShape: 'bevel',
        density: 1,
      })
      await bevelLens.refresh()
      const bevelPixels = await capturePixels({ x: 0, y: 0, width: 160, height: 120 })
      // (18, 18) is inside a 48px circular arc (dist 42.4 < 48) and outside the x + y = 48 chamfer (36 < 48).
      const outsideChamfer = bevelPixels.at(18, 18)
      const centerPixel = bevelPixels.at(80, 60)
      check(
        outsideChamfer.every((c) => c >= 252) && centerPixel[0] > 200 && centerPixel[2] < 120,
        `bevel cornerShape did not clip chamfer boundary: corner=${outsideChamfer} center=${centerPixel}`,
      )
      bevelLens.dispose()
    }

    el.style.cssText =
      'position:absolute;left:0;top:0;width:256px;height:128px;border-radius:58px;corner-shape:squircle'
    const squircleLens = mountGlassLens(el, {
      renderer: 'backdrop',
      backdrop: image,
      preset: 'prism',
      dispersion: 0,
      cornerShape: 'squircle',
      density: 1,
    })
    await squircleLens.refresh()
    const squirclePixels = await capturePixels({ x: 0, y: 0, width: 256, height: 128 })
    const outsideSquircle = squirclePixels.at(4, 4)
    // (10, 10) lies outside a 58px circle (dist 67.9 > 58) and inside a 58px squircle (L4 57.1 < 58).
    const squircleBulge = squirclePixels.at(10, 10)
    const squircleCenter = squirclePixels.at(128, 64)
    if (typeof CSS !== 'undefined' && CSS.supports?.('corner-shape', 'squircle')) {
      check(
        outsideSquircle.every((c) => c >= 252) &&
          squircleBulge[0] > 200 &&
          squircleBulge[2] < 160 &&
          squircleCenter[0] > 200 &&
          squircleCenter[2] < 120,
        `squircle cornerShape clipped superellipse corner: outside=${outsideSquircle} bulge=${squircleBulge}`,
      )
    } else {
      check(
        squircleBulge.every((c) => c >= 252) && squircleCenter[0] > 200 && squircleCenter[2] < 120,
        `unsupported squircle did not fall back to round clip: bulge=${squircleBulge}`,
      )
    }
    squircleLens.dispose()
  } finally {
    stage.remove()
    document.body.style.margin = prevMargin
    document.body.style.background = prevBg
  }
}

async function checkGradients(image: HTMLImageElement) {
  const el = document.body.appendChild(document.createElement('div'))
  el.style.cssText = 'width:260px;height:72px;border-radius:28px'
  const lens = mountGlassLens(el, {
    renderer: 'backdrop',
    preset: 'prism',
    backdrop: image,
    mapUrls: 'data',
    sliceMaps: true,
    frost: 2,
  })
  try {
    const photo = () => el.querySelector('feImage[data-glascii-img]')
    await until(photo)
    check(photo()?.getAttribute('href') === image.src, 'missing photo')
    check(!el.querySelector('image[data-glascii-img]'), 'photo painted twice')
    check(el.querySelector('feGaussianBlur[in="backdrop"]'), 'blur did not sample photo')
    const x = photo()?.getAttribute('x')
    el.style.transform = 'translateX(10px)'
    lens.syncBackdrop()
    check(photo()?.getAttribute('x') !== x, 'photo did not follow movement')
    lens.update({
      backdropScene: {
        renderMarkup: () => '<rect width="16" height="8"/>',
        sync: () => {},
      },
    })
    await until(() => el.querySelector('feComposite[in2="plate"]'))
    check(el.querySelector('[data-glascii-scene] rect'), 'missing projected scene')
    lens.setMotion('frost')
    check(!photo() && el.querySelector('image[data-glascii-img]'), 'frost lost the photo')
    lens.setMotion(null)
    check(photo(), 'photo did not return on release')
    lens.update({ preserveGradients: false })
    await until(() => el.querySelector('image[data-glascii-img]'))
    check(!photo(), 'did not switch to SourceGraphic image path')
    lens.update({ preserveGradients: undefined })
    await until(photo)
    check(!el.querySelector('image[data-glascii-img]'), 'did not restore default gradient path')
  } finally {
    lens.dispose()
    el.remove()
  }
}

async function checkRecovery(image: HTMLImageElement) {
  const el = document.createElement('div')
  el.style.cssText = 'width:320px;height:160px;box-sizing:content-box'
  document.body.append(el)
  let fail = false
  const failures: unknown[] = []
  let syncs = 0
  const lens = mountGlassLens(el, {
    backdrop: image,
    renderer: 'backdrop',
    tint: 'green',
    depth: 20,
    backdropScene: {
      renderMarkup: () => '<rect width="100" height="100"/>',
      sync(group) {
        // A delayed initial ResizeObserver callback can still sync the installed scene.
        // Inject the error only into the new SVG whose rollback we are testing.
        if (fail && group.ownerSVGElement !== installed) throw new Error('intentional sync error')
        syncs++
      },
    },
    onBakeError: (error) => failures.push(error),
  })
  await until(() => el.querySelector('feImage'))
  const installed = el.querySelector('svg')
  fail = true
  lens.update({ depth: 39 })
  await until(() => failures.length)
  fail = false
  lens.update({ depth: 20 })
  check(installed && el.querySelector('svg') === installed, 'lost the installed scene')
  const url = installed.querySelector('feImage:not([data-glascii-img])')?.getAttribute('href')
  check(url && (await fetch(url)).ok, 'released a visible map')

  const replacementError = new Error('replacement failed')
  let replacementFails = true
  lens.update({
    backdropScene: {
      renderMarkup: () => '<circle r="20"/>',
      sync() {
        if (replacementFails) throw replacementError
      },
    },
  })
  await until(() => failures.includes(replacementError))
  check(el.querySelector('svg') === installed, 'failed replacement removed the working scene')
  const before = syncs
  lens.syncBackdrop()
  check(syncs === before + 1, 'failed replacement displaced the working sync callback')
  const rejected = await lens.refresh().catch((error) => error)
  check(
    rejected === replacementError && failures.length === 2,
    'refresh must reject only its caller',
  )
  replacementFails = false
  check(await lens.refresh(), 'failed replacement could not retry')
  check(el.querySelector('[data-glascii-scene] circle'), 'retry did not install the new scene')

  el.style.display = 'none'
  lens.update({ tint: 'red', depth: 50 })
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )
  el.style.display = 'block'
  await until(() => el.querySelector('[data-glascii-tint]')?.getAttribute('fill') === 'red')
  el.style.padding = '15px'
  await until(() => el.querySelector('svg')?.getAttribute('width') === '350')
  el.style.backgroundColor = 'blue'
  lens.update({ tint: undefined })
  lens.dispose()
  check(el.style.backgroundColor === 'blue', 'lost author paint')
  el.remove()

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const button = createRef<HTMLButtonElement>()
  const actions: string[] = []
  const show = (label: string, loading = false) =>
    root.render(
      <Glass
        as="button"
        ref={button}
        type="button"
        value={label}
        disabled={loading}
        aria-busy={loading}
        onClick={(event) => actions.push(event.currentTarget.value)}
        backdrop={image}
        renderer="backdrop"
        style={{ width: 200, height: 80 }}
      >
        {label}
      </Glass>,
    )
  show('Ready')
  await until(() => container.querySelector('feImage'))
  const layer = container.querySelector('[data-glascii-backdrop]')
  const original = button.current
  check(original, 'missing button ref')
  original.click()
  show('Saving', true)
  await until(() => original.disabled && original.getAttribute('aria-busy') === 'true')
  original.click()
  show('Retry')
  await until(() => container.textContent === 'Retry' && !original.disabled)
  original.click()
  check(actions.join() === 'Ready,Retry', 'busy state allowed a second submission')
  check(button.current === original, 'state changes remounted the button')
  check(layer?.isConnected && layer.querySelector('filter'), 'React removed the inline lens')
  root.unmount()
  check(button.current === null, 'unmount left a stale button ref')
  container.remove()
}

async function checkStyleRestoration(image: HTMLImageElement) {
  for (const renderer of ['svg', 'backdrop', 'safari'] as const) {
    const el = document.body.appendChild(document.createElement('div'))
    const style = el.style
    style.cssText = 'width:160px;height:80px;backdrop-filter:blur(2px) !important'
    const mount = () => mountGlassLens(el, { renderer, backdrop: image })
    const prop = 'backdrop-filter'
    const expectFilter = (value: string, priority: string) => {
      check(style.getPropertyValue(prop) === value, `${renderer} lost ${value}`)
      check(style.getPropertyPriority(prop) === priority, `${renderer} lost the filter priority`)
    }
    const first = mount()
    await first.refresh()
    first.dispose()
    expectFilter('blur(2px)', 'important')

    const second = mount()
    await second.refresh()
    style.setProperty(prop, 'blur(7px)', 'important')
    style.setProperty('-webkit-backdrop-filter', 'blur(7px)', 'important')
    style.position = 'absolute'
    style.zIndex = '5'
    second.dispose()
    expectFilter('blur(7px)', 'important')
    if (CSS.supports('-webkit-backdrop-filter', 'blur(7px)')) {
      check(style.getPropertyValue('-webkit-backdrop-filter') === 'blur(7px)', 'lost WebKit filter')
    }
    check(style.position === 'absolute' && style.zIndex === '5', 'lost updated layout styles')

    const third = mount()
    await third.refresh()
    const value = style.getPropertyValue(prop)
    const priority = style.getPropertyPriority(prop) ? '' : 'important'
    style.setProperty(prop, value, priority)
    third.dispose()
    expectFilter(value, priority)

    // A later bake may temporarily take over a new application value.
    const pending = mount()
    style.setProperty(prop, 'blur(9px)')
    await pending.refresh()
    pending.dispose()
    expectFilter('blur(9px)', '')
    el.remove()
  }
}

async function checkScopes(baker: GlassLensBaker) {
  const host = document.createElement('div')
  const frame = document.createElement('iframe')
  document.body.append(host, frame)
  const shadow = host.attachShadow({ mode: 'open' })
  check(frame.contentDocument, 'missing test frame')
  for (const root of [shadow, frame.contentDocument]) {
    const doc = 'host' in root ? root.ownerDocument : root
    const container = 'host' in root ? root : root.body
    const el = doc.createElement('div')
    el.style.cssText = 'width:160px;height:64px;border-radius:22px'
    const peer = el.cloneNode() as HTMLDivElement
    container.append(el, peer)
    const settings = { renderer: 'svg', baker } as const
    const a = mountGlassLens(el, settings)
    const b = mountGlassLens(peer, settings)
    await until(() => root.getElementById(a.id) && root.getElementById(b.id))
    check(!document.getElementById(a.id), 'global filter escaped its tree')
    a.dispose()
    check(root.getElementById(b.id), 'removed neighboring filter')
    b.dispose()
    check(!root.querySelector('[data-glascii-internal]'), 'empty filter host leaked')
    const original = root.adoptedStyleSheets.length
    const surface = mountGlassLens(el, { renderer: 'safari', baker, preset: 'clear' })
    const other = mountGlassLens(peer, { renderer: 'safari', baker, preset: 'clear' })
    await until(() => el.dataset.glasciiSafari && peer.dataset.glasciiSafari)
    check(
      doc.defaultView?.getComputedStyle(el, '::after').backgroundImage.includes('url('),
      'missing scoped rim',
    )
    surface.dispose()
    check(
      doc.defaultView?.getComputedStyle(peer, '::after').backgroundImage.includes('url('),
      'removed neighboring rim',
    )
    other.dispose()
    check(
      root.adoptedStyleSheets.length === original && !root.querySelector('[data-glascii-internal]'),
      'scope leaked styles',
    )
  }
  host.remove()
  frame.remove()
}

async function checkOverlayResize(el: HTMLElement, baker: GlassLensBaker) {
  const widths: number[] = []
  const tracked: GlassLensBaker = {
    ...baker,
    bakeSafari(...args) {
      widths.push(args[1].width)
      return baker.bakeSafari(...args)
    },
  }
  const lens = mountGlassLens(el, { renderer: 'safari', baker: tracked, preset: 'clear' })
  await until(() => el.dataset.glasciiSafari)
  for (const imperative of [true, false]) {
    const before = widths.length
    const oldId = el.dataset.glasciiSafariId
    if (imperative) lens.setMotion('lens')
    else lens.update({ motion: 'refraction' })
    for (let i = 0; i < 4; i++) {
      el.style.width = `${el.offsetWidth + 3}px`
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
    check(widths.length === before, 'overlay requested transient size')
    if (imperative) lens.setMotion(null)
    else lens.update({ motion: null })
    await until(() => el.dataset.glasciiSafariId !== oldId)
    check(
      widths.length === before + 1 && widths.at(-1) === el.offsetWidth,
      'overlay missed final size',
    )
  }
  lens.dispose()
}

async function checkSlicedCards(baker: GlassLensBaker, image: HTMLImageElement) {
  for (const renderer of ['svg', 'backdrop'] as const) {
    const el = document.body.appendChild(document.createElement('div'))
    el.style.cssText =
      'position:fixed;top:60px;left:64px;width:376px;height:222px;border-radius:34px'
    let calls = 0
    let fail = false
    let badStrip = false
    const errors: unknown[] = []
    const lens = mountGlassLens(el, {
      renderer,
      baker: {
        ...baker,
        bake(...args) {
          calls++
          const result = baker.bake(...args)
          if (!badStrip) return result
          return result.then((maps) => {
            if (!maps?.strips) throw new Error('Expected strip data')
            const [, row, center] = maps.strips.x
            return {
              ...maps,
              strips: { ...maps.strips, x: [new Blob(['invalid PNG']), row, center] as const },
            }
          })
        },
      },
      preset: 'prism',
      backdrop: image,
      backdropScene: {
        resizeInPlace: true,
        renderMarkup: () => '<circle cx="13" cy="13" r="4"/>',
        sync(group, w, h) {
          if (fail) throw new Error('resize failed')
          group.setAttribute('data-size', `${w}x${h}`)
        },
      },
      opaqueBackdrop: (href) => href === image.currentSrc,
      density: 2,
      sliceMaps: true,
      displacementStrips: true,
      onBakeError: (error) => errors.push(error),
    })
    const filter = () =>
      renderer === 'svg' ? document.getElementById(lens.id) : el.querySelector('filter')
    const count = () => filter()?.querySelectorAll('[data-glascii-strip]').length
    await until(filter)
    const original = filter()
    check(original && count() === 10, 'missing separate displacement strips')
    const width = () =>
      Number(original.getAttribute('width')) + 2 * Number(original.getAttribute('x'))
    el.style.width = '450px'
    el.style.height = '250px'
    await until(() => width() === 450)
    check(original === filter() && calls === 1, 'two-axis stretch rebuilt the filter')
    for (const strip of original.querySelectorAll('[data-glascii-strip]')) {
      const crop = strip.nextElementSibling
      const axes = strip.getAttribute('data-glascii-strip')
      if (axes?.includes('x'))
        check(strip.getAttribute('width') === crop?.getAttribute('width'), 'strip width')
      if (axes?.includes('y'))
        check(strip.getAttribute('height') === crop?.getAttribute('height'), 'strip height')
    }
    if (renderer === 'backdrop') {
      check(!original.querySelector('[result="avgAlpha"]'), 'opaque alpha work')
      check(
        original.querySelector('feImage[data-glascii-img]')?.getAttribute('width') === '720',
        'photo width',
      )
      check(
        original.querySelector('feDisplacementMap')?.getAttribute('width') === '450',
        'sample bounds',
      )
      check(el.querySelector('[data-size="450x250"]'), 'stale scene')
      fail = true
      el.style.width = '470px'
      await until(() => errors.length)
      check(
        errors.length === 1 && width() === 450 && filter() === original,
        'failed stretch rollback',
      )
      check(
        el.querySelector('svg')?.getAttribute('viewBox') === '0 0 450 250',
        'failed viewBox rollback',
      )
      fail = false
      lens.update({})
      await until(() => width() === 470)
      lens.update({ opaqueBackdrop: undefined })
      check(filter()?.querySelector('[result="avgAlpha"]'), 'missing alpha after opacity reset')
      lens.update({ opaqueBackdrop: () => true, frost: 12 })
      check(filter()?.querySelector('[result="lightMask"]'), 'missing blurred highlight mask')
    }
    lens.update({ displacementStrips: false })
    await until(() => count() === 0)
    check(filter()?.querySelector('feOffset[result="bendX-0"]'), 'lost atlas on strip reset')
    // Decode failures can occur after baking, including on a worker cache hit.
    badStrip = true
    lens.update({ displacementStrips: true })
    check(await lens.refresh(), 'failed to fall back to the complete atlas')
    check(
      count() === 0 && filter()?.querySelector('feOffset[result="bendX-0"]'),
      'lost full atlas after strip decode failure',
    )
    check(errors.length === (renderer === 'backdrop' ? 1 : 0), 'unexpected card errors')
    lens.dispose()
    el.remove()
  }
}

async function checkRoundResize(baker: GlassLensBaker, image: HTMLImageElement) {
  for (const renderer of ['svg', 'backdrop'] as const) {
    for (const shape of ['pill', 'circle'] as const) {
      const el = document.createElement('div')
      const circle = shape === 'circle'
      el.style.borderRadius = circle ? '50%' : '999px'
      const size = (w: number, h: number) => {
        el.style.width = `${circle ? h : w}px`
        el.style.height = `${h}px`
      }
      size(410, 260)
      document.body.append(el)
      let release: () => void = () => {}
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const jobs: string[] = []
      const lens = mountGlassLens(el, {
        renderer,
        backdrop: image,
        preset: 'prism',
        ellipse: circle,
        sliceMaps: !circle,
        density: 2,
        baker: {
          ...baker,
          async bake(...args) {
            // No replacement can decode during the gesture, including on reversal.
            jobs.push(`${args[0]}@${args[1].width}x${args[1].height}`)
            if (jobs.length > 1) await gate
            return baker.bake(...args)
          },
        },
      })
      const filter = () =>
        renderer === 'svg' ? document.getElementById(lens.id) : el.querySelector('filter')
      await until(filter)
      const original = filter()
        ?.querySelector('feImage:not([data-glascii-img])')
        ?.getAttribute('href')
      check(original && Number(jobs.length) === 1, 'unexpected static preloading')
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      await frame()
      for (const [w, h] of [
        [410, 80],
        [410, 81],
        [155, 155],
        [160, 241],
        [410, 92],
      ] as const) {
        size(w, h)
        await frame()
        const f = filter()
        check(f, 'lost round filter during resize')
        for (const [axis, dim] of [
          ['x', 'width'],
          ['y', 'height'],
        ] as const) {
          const extent = Number(f.getAttribute(dim)) + 2 * Number(f.getAttribute(axis))
          check(
            extent === (dim === 'width' ? el.offsetWidth : el.offsetHeight),
            'stale round filter bounds',
          )
        }
        check(
          f.querySelector('feImage:not([data-glascii-img])')?.getAttribute('href') === original,
          'lost installed preview',
        )
        if (renderer === 'backdrop') {
          check(
            el.querySelector('svg')?.getAttribute('viewBox') === `0 0 ${el.offsetWidth} ${h}`,
            'stale round viewBox',
          )
        }
        lens.setMotion('lens')
        check(filter()?.querySelector('feDisplacementMap'), 'lost round refraction')
        lens.setMotion(null)
      }
      check(jobs.length === 2, `restarted slow disc (${renderer}, ${shape}): ${jobs}`)
      release()
      await until(
        () =>
          jobs.some(
            (job) =>
              job.endsWith(`@${el.offsetWidth}x${el.offsetHeight}`) && !job.startsWith('round/'),
          ) && !filter()?.querySelector('feOffset[result="bendRaw-0"]'),
      )
      const settled = filter()
        ?.querySelector('feImage:not([data-glascii-img])')
        ?.getAttribute('href')
      check(settled && settled !== original, 'failed to settle round field')
      // Grow from an exact single-axis atlas and change motion tiers before
      // the next paint. A delayed preview must not outlive disposal.
      size(410, 260)
      lens.update({ dispersion: 0 })
      await frame()
      check(filter()?.querySelectorAll('feDisplacementMap').length === 1, 'stale preview optics')
      check(
        filter()?.querySelector('feImage:not([data-glascii-img])')?.getAttribute('height') ===
          '260',
        'stale cap pitch',
      )
      lens.dispose()
      check(!filter(), 'round renderer survived disposal')
      el.remove()
    }
  }
}

async function exercise() {
  checkReactRefs()
  await checkReactCorners()
  const el = document.createElement('div')
  el.style.cssText = 'width:640px;height:56px;border-radius:28px'
  document.body.append(el)
  const image = new Image()
  image.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="720" height="360"><rect width="720" height="360" fill="coral"/></svg>')}`
  document.body.prepend(image)
  await image.decode()

  let calls = 0
  const baker = createGlassLensBaker({
    workerFactory: () => new Worker('/worker.js', { type: 'module' }),
    fallback: () => Promise.reject(new Error('unexpected worker fallback')),
  })
  const observed: GlassLensBaker = {
    ...baker,
    bake(...args) {
      calls++
      return baker.bake(...args)
    },
  }
  const lens = mountGlassLens(el, {
    baker: observed,
    preset: 'clear',
    renderer: 'svg',
    id: 'probe',
    sliceMaps: true,
    density: 2,
  })
  const filter = () => document.getElementById('probe')
  await until(filter)
  const initial = filter()
  const tint = el.style.backgroundColor
  lens.update({ frost: 9 })
  check(tint && tint === el.style.backgroundColor, 'preset tint lost')
  el.style.width = '660px'
  await until(() => filter()?.getAttribute('width') === '660')
  check(calls === 1 && filter() === initial, 'single-axis stretch rebaked')
  lens.setMotion('lens')
  check(filter()?.getAttribute('width') === '660', 'wrong motion variant size')
  lens.setMotion(null)
  const scales = (element: Element | null) =>
    Array.from(element?.querySelectorAll('feDisplacementMap') ?? [], (tap) =>
      tap.getAttribute('scale'),
    ).join()
  lens.update({ dispersion: 0.1 })
  const spectral = filter()
  const previous = scales(spectral)
  lens.update({ dispersion: 0.15 })
  check(
    spectral && filter() === spectral && previous !== scales(spectral),
    'replaced spectral filter',
  )
  lens.update({ dispersion: 0 })
  check(
    filter()?.querySelectorAll('feDisplacementMap').length === 1,
    'single tap did not replace RGB',
  )
  lens.update({ dispersion: 0.4 })
  check(
    calls === 1 && filter()?.getAttribute('width') === '660',
    'dispersion lost stretch or rebaked',
  )
  const restored = filter()
  lens.update({ orientation: { rotation: 120, mirrored: true } })
  await until(() => filter() !== restored)
  const rotated = filter()
  lens.update({
    innerShadows: [
      { mode: 'plus-darker', amount: [0.2, 0.2, 0.2], offsetX: 0, offsetY: 2, blur: 3, spread: 0 },
    ],
  })
  await until(() => filter() !== rotated)
  lens.update({ renderer: 'backdrop', backdrop: image, innerShadows: undefined, density: 1.25 })
  await until(() => el.querySelector('filter'))
  const svg = el.querySelector('svg')
  const before = calls
  lens.update({ tint: 'red' })
  check(
    el.querySelector('svg') === svg &&
      el.querySelector('[data-glascii-tint]')?.getAttribute('fill') === 'red',
    'tint rebuilt inline SVG',
  )
  const baseScales = scales(svg)
  const inline = el.querySelector('filter')
  lens.update({ dispersion: 0.39 })
  check(
    el.querySelector('filter') === inline && scales(svg) !== baseScales,
    'inline slider lost filter',
  )
  lens.update({ dispersion: 0.41 })
  check(el.querySelectorAll('feDisplacementMap').length === 5, 'inline tent threshold ignored')
  lens.setMotion('refraction')
  check(el.querySelectorAll('feDisplacementMap').length === 1, 'inline refraction tier missing')
  lens.update({ motion: 'frost' })
  check(
    el.querySelector('feGaussianBlur') && !el.querySelector('feDisplacementMap'),
    'inline frost missing',
  )
  lens.update({ dispersion: 0.4 })
  lens.setMotion(null)
  check(scales(el) === baseScales && calls === before, 'motion failed to restore full filter')
  el.style.width = '661px'
  await until(() => el.querySelector('svg')?.getAttribute('viewBox') === '0 0 661 56')
  check(calls === before + 1, 'fractional resize used an incompatible map')
  lens.dispose()
  check(
    !filter() && !el.querySelector('svg') && !el.style.backgroundColor,
    'failed to restore host',
  )

  const deferred = () =>
    mountGlassLens(el, { lazy: true, baker: observed, renderer: 'svg', id: 'probe' })
  el.style.position = 'absolute'
  el.style.top = '10000px'
  const atStart = calls
  const waiting = deferred()
  waiting.update({ tint: 'red', motion: 'refraction' })
  const abandoned = deferred()
  abandoned.dispose()
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )
  check(!filter() && calls === atStart && !el.style.backgroundColor, 'offscreen lens started early')
  el.style.top = '0'
  await until(filter)
  check(
    calls === atStart + 1 && el.style.backgroundColor === 'red',
    'lazy activation lost update or leaked',
  )
  check(filter()?.querySelectorAll('feDisplacementMap').length === 1, 'waiting motion was lost')
  waiting.dispose()
  el.style.top = '10000px'
  const forced = deferred()
  check(await forced.refresh(), 'offscreen refresh failed')
  check(filter() && calls === atStart + 2, 'forced activation ran more than once')
  forced.dispose()
  const eager = deferred()
  eager.update({ lazy: false })
  await until(filter)
  check(calls === atStart + 3, 'clearing lazy did not start the lens once')
  eager.dispose()
  el.style.position = el.style.top = ''

  // Changing only filter values during the initial worker job must not restart it.
  for (const renderer of ['svg', 'backdrop'] as const) {
    const start: number = calls
    const pending = mountGlassLens(el, {
      renderer,
      id: 'probe',
      baker: observed,
      backdrop: image,
      dispersion: 0,
    })
    pending.update({ dispersion: 1, frost: 8 })
    const active = () => (renderer === 'svg' ? filter() : el.querySelector('filter'))
    await until(active)
    check(calls === start + 1, 'filter-only update restarted pending maps')
    check(active()?.querySelectorAll('feDisplacementMap').length === 5, 'pending dispersion lost')
    if (renderer === 'backdrop') {
      check(
        active()?.querySelector('feGaussianBlur')?.getAttribute('stdDeviation') === '3.36',
        'pending blur lost',
      )
    }
    pending.dispose()
  }

  const auto = mountGlassLens(el, { baker })
  const originalRenderer = auto.renderer
  auto.update({ backdrop: image })
  check(auto.renderer === (originalRenderer === 'svg' ? 'svg' : 'backdrop'), 'late image failed')
  auto.update({ backdrop: null })
  check(auto.renderer === originalRenderer, 'late image removal failed')
  auto.dispose()

  await checkMovingBackdrop()
  await checkGradients(image)
  await checkAuditRegressions(image)
  await checkSlicedCards(baker, image)
  await checkRoundResize(baker, image)
  await checkRecovery(image)
  await checkStyleRestoration(image)
  await checkScopes(baker)
  await checkOverlayResize(el, baker)
  const sheet = document.createElement('style')
  sheet.textContent =
    '.occupied::before,.occupied::after{content:"icon";background-image:linear-gradient(red,blue)}'
  document.head.append(sheet)
  el.className = 'occupied'
  const overlay = mountGlassLens(el, { renderer: 'safari', baker })
  await overlay.refresh()
  for (const pseudo of ['::before', '::after'])
    check(
      getComputedStyle(el, pseudo).backgroundImage.includes('gradient'),
      'overwrote author pseudo',
    )
  el.style.setProperty('box-shadow', 'none', 'important')
  overlay.dispose()
  check(
    el.style.boxShadow === 'none' && el.style.getPropertyPriority('box-shadow') === 'important',
    'CSS-only overlay removed a newer shadow declaration',
  )
  sheet.remove()
  el.remove()
  image.remove()
  baker.dispose()

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  function render(custom: boolean, single = false, lazy = false) {
    root.render(
      <StrictMode>
        <Glass
          lazy={lazy}
          filterId="react-probe"
          renderer="svg"
          style={{ width: 160, height: 64 }}
          variants={single ? ['full'] : undefined}
          {...(custom ? { depth: 44, frost: 16 } : {})}
        />
      </StrictMode>,
    )
  }
  const active = () => document.getElementById('react-probe')
  container.style.cssText = 'position:absolute;top:10000px'
  render(true, true, true)
  await until(() => container.firstElementChild)
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )
  check(
    !active() && !container.firstElementChild?.hasAttribute('lazy'),
    'lazy React lens mounted early',
  )
  render(true, true)
  await until(active)
  const original = active()
  render(false, true)
  await until(() => active() && active() !== original)
  check(document.querySelectorAll('filter').length === 1, 'single variant was lost')
  check(
    (container.firstElementChild as HTMLElement).style
      .getPropertyValue('backdrop-filter')
      .includes('1.68px'),
    'removed frost did not reset',
  )
  render(false)
  await until(() => document.querySelectorAll('filter').length === 4)
  root.unmount()
  check(!document.querySelector('filter'), 'filters survived unmount')
  container.remove()
}

export const done = exercise()
