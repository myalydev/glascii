import { StrictMode } from 'react'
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

async function checkRecovery(image: HTMLImageElement) {
  const el = document.createElement('div')
  el.style.cssText = 'width:320px;height:160px;box-sizing:content-box'
  document.body.append(el)
  let fail = false
  let failures = 0
  const lens = mountGlassLens(el, {
    backdrop: image,
    renderer: 'backdrop',
    tint: 'green',
    depth: 20,
    backdropScene: {
      renderMarkup: () => '<rect width="100" height="100"/>',
      sync() {
        if (fail) throw new Error('intentional sync error')
      },
    },
    onBakeError: () => failures++,
  })
  await until(() => el.querySelector('feImage'))
  const installed = el.querySelector('svg')
  fail = true
  lens.update({ depth: 39 })
  await until(() => failures)
  fail = false
  lens.update({ depth: 20 })
  check(installed && el.querySelector('svg') === installed, 'lost the installed scene')
  const url = installed.querySelector('feImage')?.getAttribute('href')
  check(url && (await fetch(url)).ok, 'released a visible map')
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
  const show = (label: string) =>
    root.render(
      <Glass as="button" backdrop={image} renderer="backdrop" style={{ width: 200, height: 80 }}>
        {label}
      </Glass>,
    )
  show('Ready')
  await until(() => container.querySelector('feImage'))
  const layer = container.querySelector('[data-glascii-backdrop]')
  show('Updated')
  await until(() => container.textContent === 'Updated')
  check(layer?.isConnected && layer.querySelector('filter'), 'React removed the inline lens')
  root.unmount()
  container.remove()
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

async function exercise() {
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

  await checkRecovery(image)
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
  overlay.dispose()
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
