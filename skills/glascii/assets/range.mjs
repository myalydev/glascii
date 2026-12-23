// The compact glass slider from glascii.dev's playground: a small solid grip that lifts into a real lens while held.
// A native range input owns the value, keyboard and screen reader semantics. The optics come from glascii/core.

// The lens is baked at its held size. At rest the grip is the same element scaled down, so nothing swaps on press.
const LENS = { width: 42, height: 24 }
const GRIP = 22
const REST = [0.54, 0.58]
const HOVER = [0.59, 0.63]
const OPTICS = { refraction: 0.96, depth: 10, dispersion: 0.85, frost: 0, splay: 0, lightAngle: -45, lightIntensity: 0.94 }
// Spring gains: [stiffness, damping].
const DRAG = [680, 40]
const GLIDE = [420, 31]
const LIFT = [390, 23]
const SETTLE = [370, 25]
const HOVER_QUERY = '(hover: hover) and (pointer: fine)'
const SOLID_QUERY = '(prefers-reduced-transparency: reduce), (forced-colors: active)'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const px = value => Number(value.toFixed(2))
const matches = query => globalThis.matchMedia?.(query).matches === true
const reducedMotion = () => matches('(prefers-reduced-motion: reduce)')

// Rounded fill ends stay under the grip, then reach the track's own ends at the limits.
const endPad = fraction => clamp((fraction - 0.92) * 100, 0, 8)
const startPad = fraction => clamp((0.08 - fraction) * 100, 0, 8)
function fillBox(fraction, zero, width) {
  if (Math.abs(fraction - zero) <= 0.002) return [0, 0]
  const travel = width - GRIP
  const from = Math.min(zero, fraction)
  const to = Math.max(zero, fraction)
  const end = GRIP / 2 + to * travel + 3 + endPad(to)
  if (zero === 0) return [0, end]
  const start = GRIP / 2 + from * travel - 3 - startPad(from)
  return [start, end - start]
}

export const rangeStyles = `
.range{--rail:#00000016;--rail-held:#0000001d;--rail-lens:#e2e2e2;--tick:#0000003d;--blue-a:#1a8cff;--blue-b:#007aff;--held-a:#2997ff;--held-b:#0080ff;
  position:relative;display:flex;align-items:center;height:26px}
:host([data-mode="dark"]) .range{--rail:#ffffff29;--rail-held:#ffffff36;--rail-lens:#4f5053;--tick:#ffffff70}
.range input{appearance:none;-webkit-appearance:none;position:relative;z-index:1;width:100%;height:26px;margin:0;padding:0;
  background:none;cursor:pointer;touch-action:pan-y}
.range input:focus{outline:none}
.range input:focus-visible{outline:2px solid #4489ff;outline-offset:3px;border-radius:8px}
.range input::-webkit-slider-runnable-track{height:8px;background:none;box-shadow:none}
.range input::-webkit-slider-thumb{-webkit-appearance:none;width:22px;height:14px;margin-top:-3px;background:none;border:0;box-shadow:none}
.range input::-moz-range-track,.range input::-moz-range-progress{height:8px;background:none}
.range input::-moz-range-thumb{width:22px;height:14px;background:none;border:0}
.range-track{position:absolute;inset:50% 0 auto;height:6px;transform:translateY(-50%);border-radius:99px;overflow:hidden;
  pointer-events:none;background:var(--rail);box-shadow:inset 0 .5px 1.5px #0000000f;transition:height .18s ease-out,background-color .14s}
.range-fill{position:absolute;inset:0 auto 0 0;border-radius:99px;background:linear-gradient(var(--blue-a),var(--blue-b));
  box-shadow:inset 0 .5px 0 #ffffff4d}
.range.held .range-track{height:8px;background:var(--rail-held)}
.range.held .range-fill{background:linear-gradient(var(--held-a),var(--held-b))}
.range-tick{position:absolute;z-index:2;left:50%;top:50%;width:1.5px;height:7px;border-radius:1px;transform:translate(-50%,-50%);
  pointer-events:none;background:var(--tick)}
.range-grip{position:absolute;z-index:3;left:-10px;top:50%;width:42px;height:24px;margin-top:-12px;border-radius:99px;
  pointer-events:none;will-change:transform;background:#fff;box-shadow:0 1px 3px #00000029,0 0 0 .5px #00000038;
  transition:background-color .14s,box-shadow .18s}
.range.held .range-grip{background:#ffffff14;box-shadow:0 8px 20px #00000024,0 1px 4px #00000012,inset 0 1px 0 #fffffff5,
  inset 0 0 0 .75px #ffffff9e,inset 0 -1px 2px #00000014;transition:background-color .09s,box-shadow .12s}
.range.held.solid .range-grip{background:#fff}
@media(hover:hover) and (pointer:fine){.range:hover:not(.held) .range-grip{box-shadow:0 2px 6px #0000002e,0 0 0 .5px #00000047}}
@media(forced-colors:active){
  .range-track{border:1px solid CanvasText}.range-fill{background:Highlight;forced-color-adjust:none}
  .range-grip{background:ButtonFace;border:3px solid ButtonText}}
`

// One lens serves every slider in the panel, because only one can be held at a time.
export function createRangeLens(core, root, paper) {
  const id = 'glascii-studio-grip-' + Math.random().toString(36).slice(2, 8)
  const lens = core.normalizeGlassParams(OPTICS)
  const native = core.supportsGlassLensBackdrop()
  const options = { baker: core.getSharedGlassLensBaker(), mapUrls: 'data' }
  let active = null
  let ready = false
  let painted = ''

  // Safari and Firefox cannot refract the page through CSS, so the lens redraws the track beneath it.
  const scene = {
    renderMarkup(width, height, margin) {
      painted = ''
      const [x, y, w, h] = [-margin, -margin, width + margin * 2, height + margin * 2]
      return `<rect data-paper x="${x}" y="${y}" width="${w}" height="${h}"/><g data-world>
        <rect data-rail y="-4" height="8" rx="4"/><rect data-fill y="-4" height="8" rx="4"/>
        <rect data-tick y="-3.5" width="1.5" height="7" rx=".75"/></g>`
    },
    sync(group, width, height) {
      if (!active) return
      const { x, sx, sy, trackWidth, fraction, zero, wrap } = active
      const key = [active.id, x.toFixed(2), sx.toFixed(4), sy.toFixed(4), fraction.toFixed(4), trackWidth, paper()].join()
      if (key === painted) return
      painted = key
      const css = getComputedStyle(wrap)
      const part = name => group.querySelector(`[data-${name}]`)
      const paint = (name, attributes) => {
        for (const [attribute, value] of Object.entries(attributes)) part(name).setAttribute(attribute, String(value))
      }
      // Undo the grip's own stretch so the track keeps its real size inside the lens.
      paint('world', { transform: `translate(${width / 2} ${height / 2}) scale(${px(1 / sx * 100) / 100} ${px(1 / sy * 100) / 100}) translate(${px(-(GRIP / 2 + x))} 0)` })
      const [start, size] = fillBox(fraction, zero, trackWidth)
      paint('paper', { fill: paper() })
      paint('rail', { width: px(trackWidth), fill: css.getPropertyValue('--rail-lens').trim() })
      paint('fill', { x: px(start), width: px(size), fill: css.getPropertyValue('--held-b').trim() })
      paint('tick', { x: px(trackWidth / 2 - 0.75), fill: css.getPropertyValue('--tick').trim(), opacity: zero > 0 ? 1 : 0 })
    },
  }
  const host = native
    ? new core.GlassLensFilter(id, { ...options, root, variants: ['full'] })
    : new core.GlassLensBackdropHost(id, { ...options, scene, tint: 'rgba(255,255,255,0.03)' })

  function show(state) {
    state.wrap.classList.toggle('solid', !ready)
    if (!ready) return
    if (native) state.grip.style.backdropFilter = core.glassLensBackdrop(id, lens, 1)
    else host.syncBackdrop()
  }
  const radius = LENS.height / 2
  host.update({
    ...LENS, lens, density: Math.min(2, globalThis.devicePixelRatio || 1),
    corners: { topLeft: radius, topRight: radius, bottomRight: radius, bottomLeft: radius },
  }).then(ok => {
    ready = ok && !matches(SOLID_QUERY)
    if (active) show(active)
  }).catch(error => console.warn('Glascii Studio kept a solid slider grip.', error))

  function release(state) {
    if (active !== state) return
    active = null
    state.wrap.classList.remove('solid')
    if (native) state.grip.style.backdropFilter = ''
    else host.detach()
  }
  return {
    acquire(state) {
      if (active === state) return show(state)
      if (active) release(active)
      active = state
      painted = ''
      if (!native && ready) host.attach(state.grip, 'rgba(255,255,255,0.03)')
      show(state)
    },
    move(state) { if (active === state && ready && !native) host.syncBackdrop() },
    release,
    dispose() { active = null; host.dispose() },
  }
}

export function mountRange(input, lens, signal) {
  const min = Number(input.min)
  const span = Number(input.max) - min
  const step = Number(input.step) || 1
  const digits = (String(step).split('.')[1] ?? '').length
  const zero = min < 0 && min + span > 0 ? -min / span : 0
  const wrap = document.createElement('div')
  wrap.className = 'range'
  wrap.innerHTML = '<span class="range-track"><span class="range-fill"></span></span>' +
    (zero ? '<span class="range-tick"></span>' : '') + '<span class="range-grip"></span>'
  for (const part of wrap.children) part.setAttribute('aria-hidden', 'true')
  input.replaceWith(wrap)
  wrap.firstChild.after(input)
  const grip = wrap.querySelector('.range-grip')
  const fill = wrap.querySelector('.range-fill')
  const on = (target, type, run, options) => target.addEventListener(type, run, { signal, ...options })

  const read = () => clamp((Number(input.value) - min) / span, 0, 1)
  const state = { id: input.id, wrap, grip, zero, x: 0, sx: REST[0], sy: REST[1], fraction: read(), trackWidth: 0 }
  const speed = { x: 0, sx: 0, sy: 0 }
  const target = { x: 0, sx: REST[0], sy: REST[1] }
  const wobble = { x: 0, v: 0 }
  let positionGain = GLIDE
  let scaleGain = SETTLE
  let ratio = state.fraction
  let travel = 0
  let drag = null
  let held = false
  let hovered = false
  let holdUntil = 0
  let frame = 0
  let last = 0
  let letGo = 0

  const rest = () => hovered ? HOVER : REST
  function hold(next) {
    clearTimeout(letGo)
    if (next) lens.acquire(state)
    // Let the grip close over the glass before removing it.
    else letGo = setTimeout(() => lens.release(state), 150)
    held = next
    wrap.classList.toggle('held', next)
  }
  function render() {
    state.fraction = travel > 0 ? clamp(state.x, 0, travel) / travel : ratio
    grip.style.transform = `translate3d(${px(state.x)}px,0,0) scale(${state.sx.toFixed(3)},${state.sy.toFixed(3)})`
    const [start, size] = fillBox(state.fraction, zero, state.trackWidth)
    fill.style.left = px(start) + 'px'
    fill.style.width = px(size) + 'px'
    if (held) lens.move(state)
  }
  function settle() {
    cancelAnimationFrame(frame)
    frame = 0
    if (held && !drag) hold(false)
    ;[target.sx, target.sy] = held ? [1, 1] : rest()
    Object.assign(state, target)
    Object.assign(speed, { x: 0, sx: 0, sy: 0 })
    Object.assign(wobble, { x: 0, v: 0 })
    render()
  }
  function measure() {
    const width = wrap.offsetWidth
    if (!width) return false
    state.trackWidth = width
    travel = Math.max(0, width - GRIP)
    return true
  }
  function tick(now) {
    const dt = clamp((now - last) / 1000, 0.001, 0.032)
    last = now
    // Speed and pulling past an end stretch the held lens.
    const past = Math.max(0, -state.x, state.x - travel)
    const pull = held ? Math.min(1, Math.max(Math.min(0.65, past / 8 * 0.65), 0.0095 * Math.abs(speed.x) ** 0.72)) : 0
    const steps = dt > 0.012 ? 2 : 1
    const h = dt / steps
    if (held && !drag && now >= holdUntil && Math.abs(speed.x) < 34 && Math.abs(target.x - state.x) < 1.5) {
      hold(false)
      scaleGain = SETTLE
    }
    for (let i = 0; i < steps; i++) {
      wobble.v += (240 * (pull - wobble.x) - 19 * wobble.v) * h
      wobble.x = clamp(wobble.x + wobble.v * h, -0.25, 1)
      ;[target.sx, target.sy] = held ? [1 + 0.11 * wobble.x, 1 - 0.075 * wobble.x] : rest()
      for (const [key, [stiffness, damping]] of [['x', positionGain], ['sx', scaleGain], ['sy', scaleGain]]) {
        speed[key] += ((target[key] - state[key]) * stiffness - speed[key] * damping) * h
        state[key] += speed[key] * h
      }
    }
    const still = Math.abs(target.x - state.x) < 0.08 && Math.abs(speed.x) < 0.5 &&
      Math.abs(target.sx - state.sx) + Math.abs(target.sy - state.sy) < 0.003 &&
      Math.abs(speed.sx) + Math.abs(speed.sy) + Math.abs(wobble.v) < 0.03
    if (still && (drag || !held)) return settle()
    render()
    frame = requestAnimationFrame(tick)
  }
  function wake() {
    if (reducedMotion()) return settle()
    if (frame) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  function follow(clientX) {
    const raw = clientX - drag.left - GRIP / 2
    const inside = clamp(raw, 0, travel)
    const wanted = min + (travel ? inside / travel : 0) * span
    const value = clamp(Number((min + Math.round((wanted - min) / step) * step).toFixed(digits)), min, min + span)
    ratio = (value - min) / span
    // A soft stop: the grip gives up to 8px past either end.
    const excess = raw - inside
    const give = 1 - Math.min(1, Math.abs(excess) / 144)
    target.x = ratio * travel + Math.sign(excess) * 8 * (1 - give ** 3)
    if (Number(input.value) !== value) {
      input.value = String(value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  function start(clientX, jump) {
    if (!measure()) return
    drag = { left: wrap.getBoundingClientRect().left, from: clientX, moved: false, at: performance.now() }
    positionGain = GLIDE
    scaleGain = LIFT
    hold(true)
    if (jump) follow(clientX)
    wake()
  }
  function move(clientX) {
    if (!drag.moved && Math.abs(clientX - drag.from) > 3) {
      drag.moved = true
      positionGain = DRAG
    }
    follow(clientX)
    wake()
  }
  function end(cancelled) {
    if (!drag) return
    const { moved, at } = drag
    const now = performance.now()
    drag = null
    target.x = ratio * travel
    positionGain = GLIDE
    // A tap keeps the glass up long enough to be seen.
    holdUntil = moved || cancelled ? 0 : Math.abs(target.x - state.x) > 4 ? now + 140 : Math.max(at + 115, now + 70)
    if (moved || cancelled) {
      hold(false)
      scaleGain = SETTLE
    }
    wake()
  }

  let pointer = null
  on(input, 'pointerdown', event => {
    if (event.pointerType === 'touch' || !event.isPrimary || event.button) return
    event.preventDefault()
    input.focus({ preventScroll: true, focusVisible: false })
    pointer = event.pointerId
    try { input.setPointerCapture(pointer) } catch { /* The pointer already ended. */ }
    start(event.clientX, true)
  })
  on(input, 'pointermove', event => { if (drag && event.pointerId === pointer) move(event.clientX) })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(input, type, event => {
      if (event.pointerId !== pointer) return
      pointer = null
      end(type === 'pointercancel')
    })
  }
  on(window, 'blur', () => { pointer = null; end(true) })

  // Touch: the grip answers at once, a sideways swipe grabs it and a vertical swipe scrolls the panel.
  let touch = null
  const find = event => Array.from(event.changedTouches).find(item => item.identifier === touch?.id)
  on(wrap, 'touchstart', event => {
    const point = event.changedTouches[0]
    if (touch || !point || !measure()) return
    const distance = Math.abs(point.clientX - wrap.getBoundingClientRect().left - GRIP / 2 - state.x)
    touch = { id: point.identifier, x: point.clientX, y: point.clientY, locked: distance <= 32, scrolling: false }
    if (!touch.locked) return
    event.preventDefault()
    start(point.clientX, distance > 16)
  }, { passive: false })
  on(wrap, 'touchmove', event => {
    const point = find(event)
    if (!point || touch.scrolling) return
    if (!touch.locked) {
      const dx = Math.abs(point.clientX - touch.x)
      const dy = Math.abs(point.clientY - touch.y)
      if (dx < 4 && dy < 4) return
      if (dx < dy * 0.75) { touch.scrolling = true; return }
      touch.locked = true
      start(point.clientX, true)
    }
    event.preventDefault()
    if (drag) move(point.clientX)
  }, { passive: false })
  const finish = event => {
    if (!find(event)) return
    const { locked, scrolling, x } = touch
    const cancelled = event.type === 'touchcancel'
    touch = null
    if (scrolling) return
    if (!cancelled) event.preventDefault()
    if (!locked && !cancelled) start(x, true)
    end(cancelled)
  }
  on(wrap, 'touchend', finish, { passive: false })
  on(wrap, 'touchcancel', finish)

  on(wrap, 'pointerenter', event => {
    if (event.pointerType !== 'mouse' || !matches(HOVER_QUERY)) return
    hovered = true
    if (!held) { scaleGain = LIFT; wake() }
  })
  on(wrap, 'pointerleave', () => {
    if (!hovered) return
    hovered = false
    if (!held) { scaleGain = SETTLE; wake() }
  })
  // Arrow keys and assistive technology change the native input directly.
  on(input, 'input', () => {
    if (drag) return
    ratio = read()
    measure()
    target.x = ratio * travel
    if (reducedMotion()) return settle()
    holdUntil = performance.now() + 180
    positionGain = GLIDE
    scaleGain = LIFT
    if (!held) hold(true)
    wake()
  })

  function sync(animate = false) {
    if (drag) return
    ratio = read()
    const visible = measure()
    target.x = ratio * travel
    if (animate && visible) { positionGain = GLIDE; wake() } else settle()
  }
  const resize = new ResizeObserver(() => { if (!drag && !frame) sync() })
  resize.observe(wrap)
  signal.addEventListener('abort', () => {
    resize.disconnect()
    cancelAnimationFrame(frame)
    clearTimeout(letGo)
  }, { once: true })
  sync()
  return { sync }
}
