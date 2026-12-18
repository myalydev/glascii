import { createRef, StrictMode, type CSSProperties, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Glass } from '../../src/react.js'
import { createGlassLensBaker, mountGlassLens } from '../../src/browser.js'
import type { GlassLensBaker } from '../../src/core/glassLensBakeQueue.js'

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
      sync() {
        if (fail) throw new Error('intentional sync error')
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
  const url = installed.querySelector('feImage')?.getAttribute('href')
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
      const original = filter()?.querySelector('feImage')?.getAttribute('href')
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
          f.querySelector('feImage')?.getAttribute('href') === original,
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
        () => jobs.length >= 3 && !filter()?.querySelector('feOffset[result="bendRaw-0"]'),
      )
      const settled = filter()?.querySelector('feImage')?.getAttribute('href')
      check(settled && settled !== original, 'failed to settle round field')
      // Grow from an exact single-axis atlas and change motion tiers before
      // the next paint. A delayed preview must not outlive disposal.
      size(410, 260)
      lens.update({ dispersion: 0 })
      await frame()
      check(filter()?.querySelectorAll('feDisplacementMap').length === 1, 'stale preview optics')
      check(filter()?.querySelector('feImage')?.getAttribute('height') === '260', 'stale cap pitch')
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
