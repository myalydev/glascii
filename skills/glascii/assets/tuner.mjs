// Temporary developer tooling. Production components only need the returned Glascii options.
import { createRangeLens, mountRange, rangeStyles } from './range.mjs'

const controls = [
  ['refraction', 'Refraction', 0, 1, .01],
  ['depth', 'Depth', 1, 100, 1, 'px'],
  ['frost', 'Frost', 0, 100, .5],
  ['dispersion', 'Dispersion', 0, 1, .01],
  ['saturation', 'Saturation', 0, 2, .01],
  ['opacity', 'Tint opacity', 0, 100, .5, '%'],
  ['lightAngle', 'Light angle', -180, 180, 1, '°'],
  ['lightIntensity', 'Intensity', 0, 1, .01],
  ['splay', 'Splay', 0, 1, .01],
]
const surfaces = {
  // Light and dark depth, frost, light and dark white tint percentages.
  button: [16, 18, .5, 4, 0],
  bar: [16, 18, .5, 8, 0],
  panel: [20, 22, 4, 24, 3],
  menu: [16, 18, 2, 16, 0],
  notice: [16, 18, 3, 20, 2],
  thumb: [15, 15, 0, 2, 2],
  volume: [36, 36, .5, 8, 0],
}
const tones = ['light', 'dark']
const tintPattern = /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0?\.\d+|0|1(?:\.0+)?)\s*\)$/i

function colorParts(tint) {
  const parts = tintPattern.exec(tint === 'transparent' ? 'rgba(255,255,255,0)' : tint)
  if (!parts || parts.slice(1,4).some(n => Number(n) > 255)) throw Error('Use an rgba(r,g,b,a) tint')
  return {
    color: '#'+parts.slice(1,4).map(n => Number(n).toString(16).padStart(2,'0')).join(''),
    opacity: Number((Number(parts[4])*100).toFixed(3)),
  }
}

function material(values) {
  const result = {}
  for (const [key,,min,max] of controls) {
    if (key === 'opacity') continue
    const value = values[key]
    if (!Number.isFinite(value) || value < min || value > max) throw Error('Invalid '+key)
    result[key] = value
  }
  colorParts(values.tint)
  result.tint = values.tint
  return result
}

// Shared with the optional local handoff. Only the two numeric materials can leave the page.
export function settingsPair(value) {
  return { light: material(value.light), dark: material(value.dark) }
}

export function glassDefaults(kind = 'bar', tone = 'light') {
  if (!Object.hasOwn(surfaces,kind) || !tones.includes(tone)) throw Error('Unknown surface or theme')
  const [lightDepth,darkDepth,frost,lightTint,darkTint] = surfaces[kind]
  const dark = tone === 'dark'
  const thumb = kind === 'thumb'
  return {
    refraction: thumb ? .94 : dark ? 1 : .85,
    depth: dark ? darkDepth : lightDepth,
    frost,
    dispersion: thumb ? .25 : .12,
    saturation: thumb ? 1.1 : dark ? (kind === 'button' ? 1.2 : 1.15) : kind === 'panel' ? 1.4 : 1.3,
    tint: 'rgba(255,255,255,'+(dark ? darkTint : lightTint)/100+')',
    lightAngle: kind === 'button' ? -45 : -42,
    lightIntensity: dark && kind === 'menu' ? .32 : 1,
    splay: 0,
  }
}

// The sliders use the same optics as the product. Pass the project's own glascii/core module, or a URL to it.
const CORE = 'https://cdn.jsdelivr.net/npm/glascii@0.1.6/dist/core/index.js'
let core = null
export async function loadGlassControls(source = CORE) {
  const loaded = typeof source === 'string' ? await import(/* @vite-ignore */ source) : await source
  if (!loaded?.GlassLensFilter || !loaded.GlassLensBackdropHost) throw Error('Pass the glascii/core module or its URL')
  core = loaded
}

const styles = `
:host{all:initial;position:fixed;z-index:2147483646;right:16px;bottom:16px;display:block;
  width:min(352px,calc(100vw - 24px));color-scheme:light;font:14px/1.35 system-ui,sans-serif;
  letter-spacing:normal;text-align:left;color:#17181a;--muted:#63666d;--line:#e5e6e8;
  --ink:#17181a;--paper:#fff;--base:#f1f2f4;--edge:#d7d9dd;--track:#e1e3e8;--selection:white}
:host([data-side="left"]){right:auto;left:16px}
:host([data-mode="dark"]){color-scheme:dark;--ink:#fafafa;--paper:#202125;--line:#3c3d42;
  --base:#303136;--edge:#494a50;--muted:#b6b9c1;--track:#51525a;--selection:#45464b;color:var(--ink)}
*{box-sizing:border-box}
[hidden],.wrap[hidden],.reopen[hidden]{display:none}
.wrap{display:flex;flex-direction:column;border-radius:18px;background:var(--paper);
  max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow:hidden;
  box-shadow:0 12px 44px #10182b18,0 2px 8px #10182b0a,0 0 0 1px #14142012}
header,.actions,.tint,.choice,:where(button){display:flex;align-items:center;gap:8px}
header{padding:12px 12px 10px 17px;gap:3px}
header .mark{display:flex;align-items:center;margin-right:5px}
#target{font-size:13px;letter-spacing:-.15px;font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.context{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 -5px 0 0}
#suggest{font-size:12px;min-height:30px;padding:3px 5px;color:#0668ce;gap:4px;flex-shrink:0}
:host([data-mode=dark]) #suggest{color:#81bbff}
#suggest svg{width:14px;height:14px}
h2{margin:0;font-size:16px;font-weight:600;letter-spacing:-.55px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1}
:where(button),input{font:inherit;color:inherit;margin:0}
:where(button){appearance:none;justify-content:center;border:none;border-radius:9px;cursor:pointer;
  min-height:32px;padding:6px 10px;font-size:13px;font-weight:520;background:transparent}
:where(button:hover){background:var(--base)}
button:disabled{opacity:.5;cursor:wait}
button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid #4489ff;outline-offset:2px}
button > svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.icon{width:30px;padding:0;color:var(--muted)}
.choices{display:flex;gap:10px;padding:0 16px 14px;border-bottom:1px solid var(--line)}
.choice{background:var(--base);border-radius:9px;padding:3px;gap:2px;flex:1}
.choice label{position:relative;flex:1;display:flex;justify-content:center;align-items:center;
  min-height:26px;gap:4px;color:var(--muted);font-size:12px;font-weight:500;cursor:pointer;border-radius:7px}
.choice input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.choice label:has(input:checked){color:var(--ink);background:var(--selection);box-shadow:0 1px 3px #0002,0 0 0 1px #00000006}
.choice label:has(input:focus-visible){outline:2px solid #3388ed;outline-offset:2px}
.choice svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round;stroke-width:1.8}
.scroll{min-height:0;overflow:auto;overscroll-behavior:contain;padding:7px 16px 0;scrollbar-width:thin}
.row{display:grid;grid-template-columns:83px minmax(52px,1fr) 52px;gap:10px;min-height:36px;
  align-items:center;font-size:13px;font-variant-numeric:tabular-nums}
.row:focus-within{position:relative;z-index:1}
.row .range{margin-right:6px}
.value{background:var(--base);display:flex;align-items:center;padding:4px 6px;border-radius:7px;gap:2px;min-height:25px;font-size:12px}
.value span{color:var(--muted);font-size:11px}
input[type=number]{appearance:textfield;width:100%;min-width:0;padding:0;border:none;text-align:right;background:none;font-variant-numeric:tabular-nums}
input::-webkit-inner-spin-button,input::-webkit-outer-spin-button{appearance:none}
.tint{justify-content:space-between;margin-top:8px;padding:12px 0 2px;border-top:1px solid var(--line);font-size:13px}
.swatch{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--muted)}
input[type=color]{border:1px solid var(--edge);width:28px;height:24px;border-radius:6px;padding:2px;background:var(--paper);cursor:pointer}
input[type=color]::-webkit-color-swatch-wrapper{padding:0}
input[type=color]::-webkit-color-swatch{border:none;border-radius:3px}
details{border-top:1px solid var(--line);margin-top:6px}
summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;
  min-height:41px;font-weight:500;font-size:13px}
summary::-webkit-details-marker{display:none}
summary::after{content:'';margin-right:5px;width:6px;height:6px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:rotate(45deg) translateY(-2px)}
details[open] summary::after{transform:rotate(225deg)}
details[open]{padding-bottom:10px}
footer{padding:12px 16px 15px;border-top:1px solid var(--line)}
.actions{justify-content:flex-end;gap:8px}
.actions button{min-height:34px;gap:5px;font-size:13px}
#reset{margin-right:auto;color:var(--muted);padding:4px}
#copy{border:1px solid var(--edge)}
.actions .primary{background:var(--ink);color:var(--paper);padding-inline:21px}
.actions .primary:hover{opacity:.88}
p{margin:0 0 8px;color:var(--muted);font-size:12px}
textarea{width:100%;min-height:72px;color:inherit;background:var(--base);border:1px solid var(--line)}
.reopen{background:var(--paper);border-radius:24px;box-shadow:0 5px 20px #0003;padding:10px 16px}
@media(max-width:620px){
  :host,:host([data-side=left]){left:10px;right:auto;bottom:max(10px,env(safe-area-inset-bottom));width:calc(100vw - 20px)}
  :host([data-side=left]){top:max(10px,env(safe-area-inset-top));bottom:auto}
  .wrap{max-height:min(59dvh,570px)}
  header{padding:8px 14px 5px}
  .choices{padding:0 14px 8px}
  .row{grid-template-columns:85px 1fr 52px;min-height:37px}
  footer{padding:10px 14px 12px}
  .choice label{min-height:30px}
  .icon{width:34px;min-height:34px}
  .reopen{margin-left:auto}
}
@media(max-height:480px){.wrap{max-height:calc(100dvh - 24px)} .choices{padding-bottom:6px} header{padding-block:4px} footer{padding-block:4px}}
:host([data-folded]){width:auto;left:auto;right:12px}
${rangeStyles}`

// Official Glascii wordmark symbol from glascii.dev.
const logo = `<svg width="24" height="14" viewBox="-52 -29 104 58" fill="none" aria-hidden="true"><path d="M-24.89 -26.82 -26.64 -26.65 -28.37 -26.36 -30.09 -25.96 -31.77 -25.45 -33.41 -24.83 -35.01 -24.10 -36.57 -23.28 -38.06 -22.35 -39.49 -21.32 -40.85 -20.21 -42.13 -19.01 -43.33 -17.72 -44.45 -16.36 -45.47 -14.93 -46.40 -13.44 -47.23 -11.89 -47.95 -10.29 -48.57 -8.64 -49.08 -6.96 -49.48 -5.25 -49.77 -3.51 -49.94 -1.76 -50.00 -0.01 -49.94 1.76 -49.77 3.51 -49.48 5.25 -49.08 6.96 -48.57 8.64 -47.95 10.29 -47.23 11.89 -46.40 13.44 -45.47 14.93 -44.45 16.36 -43.33 17.72 -42.13 19.01 -40.85 20.21 -39.49 21.32 -38.06 22.35 -36.57 23.28 -35.01 24.10 -33.41 24.83 -31.77 25.45 -30.09 25.96 -28.37 26.36 -26.64 26.65 -24.89 26.82 -23.13 26.88 23.13 26.88 24.89 26.82 26.64 26.65 28.37 26.36 30.09 25.96 31.77 25.45 33.41 24.83 35.01 24.10 36.57 23.28 38.06 22.35 39.49 21.32 40.85 20.21 42.13 19.01 43.33 17.72 44.45 16.36 45.47 14.93 46.40 13.44 47.23 11.89 47.95 10.29 48.57 8.64 49.08 6.96 49.48 5.25 49.77 3.51 49.94 1.76 50.00 0.01 49.94 -1.76 49.77 -3.51 49.48 -5.25 49.08 -6.96 48.57 -8.64 47.95 -10.29 47.23 -11.89 46.40 -13.44 45.47 -14.93 44.45 -16.36 43.33 -17.72 42.13 -19.01 40.85 -20.21 39.49 -21.32 38.06 -22.35 36.57 -23.28 35.01 -24.10 33.41 -24.83 31.77 -25.45 30.09 -25.96 28.37 -26.36 26.64 -26.65 24.89 -26.82 23.13 -26.88 -23.13 -26.88ZM29.58 -13.46 30.70 -13.27 31.81 -13.01 32.89 -12.68 33.96 -12.28 34.99 -11.82 35.99 -11.28 36.96 -10.68 37.88 -10.02 38.76 -9.30 39.59 -8.52 40.37 -7.69 41.09 -6.81 41.75 -5.89 42.35 -4.92 42.88 -3.92 43.35 -2.89 43.75 -1.82 44.08 -0.74 44.34 0.37 44.53 1.49 44.64 2.62 44.68 3.77 44.64 4.91 44.53 6.04 44.34 7.16 44.08 8.26 43.75 9.35 43.35 10.41 42.88 11.45 42.35 12.45 41.75 13.42 41.09 14.34 40.37 15.22 39.59 16.05 38.76 16.82 37.88 17.55 36.96 18.21 35.99 18.81 34.99 19.34 33.96 19.81 32.89 20.21 31.81 20.54 30.70 20.80 29.58 20.99 28.45 21.10 27.16 21.14 -18.80 21.14 -20.09 21.10 -21.22 20.99 -22.34 20.80 -23.45 20.54 -24.53 20.21 -25.60 19.81 -26.63 19.34 -27.63 18.81 -28.60 18.21 -29.52 17.55 -30.40 16.82 -31.23 16.05 -32.01 15.22 -32.73 14.34 -33.39 13.42 -33.99 12.45 -34.52 11.45 -34.99 10.41 -35.39 9.35 -35.72 8.26 -35.98 7.16 -36.17 6.04 -36.28 4.91 -36.31 3.76 -36.28 2.62 -36.17 1.49 -35.98 0.37 -35.72 -0.74 -35.39 -1.82 -34.99 -2.89 -34.52 -3.92 -33.99 -4.92 -33.39 -5.89 -32.73 -6.81 -32.01 -7.69 -31.23 -8.52 -30.40 -9.30 -29.52 -10.02 -28.60 -10.68 -27.63 -11.28 -26.63 -11.82 -25.60 -12.28 -24.53 -12.68 -23.45 -13.01 -22.34 -13.27 -21.22 -13.46 -20.09 -13.57 -18.80 -13.61 27.16 -13.61 28.45 -13.57Z" fill="currentColor" fill-rule="evenodd"/>          </svg>`
const paths = {
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
  moon:'M20 14A8.4 8.4 0 0 1 10 4a8.4 8.4 0 1 0 10 10Z',
  spark:'m10 4 2.4 6.6L19 13l-6.6 2.4L10 22l-2.4-6.6L1 13l6.6-2.4L10 4Zm9-3v6m-3-3h6',
  dock: 'M3 4h18v16H3z M15 4v16 M6 12h6 M9 9l-3 3 3 3',
  fold: 'M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  reset: 'M3 5v5h5M3.5 10A9 9 0 1 1 4 17',
  tune: 'M3 7h5m4 0h9M3 17h10m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  copy: 'M9 8h11v13H9z M15 5V3H4v13h2',
}
const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`
const iconButton = (key, label) => `<button class="icon" id="${key}" aria-label="${label}" title="${label}">${icon(key)}</button>`

function panel() {
  const host = document.createElement('div')
  host.dataset.glasciiTuner = ''
  const root = host.attachShadow({mode:'open'})
  root.innerHTML = `<style>${styles}</style>
    <button hidden class="reopen" id="reopen">${icon('tune')} Tune glass</button>
    <section class="wrap" aria-labelledby="heading">
      <header><span class="mark">${logo}</span><h2 id="heading">Glascii Studio</h2>
        ${iconButton('dock','Move panel')}${iconButton('fold','Minimize')}${iconButton('close','Cancel tuning')}
      </header>
      <div class="choices">
        <div class="choice" role="radiogroup" aria-label="Compare">
          <label><input type="radio" name="compare" value="before">Before</label>
          <label><input type="radio" name="compare" value="after" checked>After</label>
        </div>
        <div class="choice" role="radiogroup" aria-label="Theme">
          <label><input type="radio" name="theme" value="light">${icon('sun')}Light</label>
          <label><input type="radio" name="theme" value="dark">${icon('moon')}Dark</label>
        </div>
      </div>
      <div class="scroll">
        <div class="context"><span id="target"></span><button id="suggest">${icon('spark')}Use suggestion</button></div>
        <div id="optics"></div>
        <label class="tint">Tint color<span class="swatch"><span id="hex"></span><input type="color" id="color" value="#ffffff"></span></label>
        <div id="alpha"></div>
        <details><summary>Lighting and shape</summary><div id="lighting"></div></details>
      </div>
      <footer>
        <p role="status" hidden></p><textarea readonly aria-label="Settings to copy" hidden></textarea>
        <div class="actions"><button id="reset">${icon('reset')} Reset</button><button id="copy">${icon('copy')} Copy settings</button><button id="apply" class="primary">Apply</button></div>
      </footer>
    </section>`
  return {host,root}
}

// preview(null, mode) restores the original. preview(options, mode) renders just the chosen scope.
export function openGlassTuner({
  label = 'Tune glass', kind = 'bar', mode = 'light', current = {}, suggested = {},
  preview, save, onCancel, side, targets = [],
} = {}) {
  if (typeof preview !== 'function' || !tones.includes(mode)) throw Error('Supply preview and a valid theme')
  if (!core) throw Error('Await loadGlassControls() before opening a tuner')
  const initialMode = mode
  const initial = {}
  const recommendation = {}
  for (const tone of tones) {
    const baseline = glassDefaults(kind,tone)
    initial[tone] = material({...baseline,...current[tone]})
    recommendation[tone] = material({...baseline,...suggested[tone]})
  }
  const draft = settingsPair(recommendation)
  let before = false
  let finished = false
  let frame = 0
  let saving = false
  const {host,root} = panel()
  const el = id => root.getElementById(id)
  const status = root.querySelector('[role=status]')
  const fallback = root.querySelector('textarea')
  const editor = root.querySelector('section')
  const rows = new Map()
  const previousFocus = document.activeElement
  host.dataset.side = side ?? 'right'
  let placed = !!side
  el('target').textContent = label
  el('target').title = label
  const tell = text => {
    status.hidden = !text
    status.textContent = text
    fallback.hidden = true
  }

  function paint() {
    cancelAnimationFrame(frame)
    frame = 0
    preview(before ? null : {...draft[mode]},mode)
  }
  function updateRow(key,value) {
    const {slider,range,number,unit} = rows.get(key)
    if (Number(slider.value) !== value) {
      slider.value = value
      range.sync(true)
    }
    slider.setAttribute('aria-valuetext',value+unit)
    if (root.activeElement !== number) number.value = value
  }
  function sync() {
    host.dataset.mode = mode
    root.querySelector('input[value="'+mode+'"]').checked=true
    root.querySelector(before?'input[value="before"]':'input[value="after"]').checked=true
    const {color,opacity} = colorParts(draft[mode].tint)
    el('color').value = color
    el('hex').textContent = color.toUpperCase()
    for (const [key] of controls) updateRow(key,key==='opacity'?opacity:draft[mode][key])
    el('apply').disabled = before || saving
    tell(before ? 'Original appearance. Edit any value to preview your glass.' : '')
  }
  function edit(key,value) {
    if (key==='color'||key==='opacity') {
      const {color,opacity} = colorParts(draft[mode].tint)
      const hex = key==='color' ? value : color
      const alpha = key==='opacity' ? value : opacity
      const rgb = [1,3,5].map(i => Number.parseInt(hex.slice(i,i+2),16))
      draft[mode].tint = 'rgba('+rgb.join(',')+','+Number((alpha/100).toFixed(5))+')'
    } else draft[mode][key] = value
    before = false
    sync()
    if (!frame) frame=requestAnimationFrame(paint)
  }
  const session = new AbortController()
  const lens = createRangeLens(core,root,()=>mode==='dark'?'#202125':'#ffffff')
  for (const [key,name,min,max,step,unit=''] of controls) {
    const row=document.createElement('div')
    row.className='row'
    row.innerHTML=`<span>${name}</span>
      <input type="range" id="${key}" aria-label="${name}" min="${min}" max="${max}" step="${step}">
      <div class="value"><input type="number" aria-label="${name} value" min="${min}" max="${max}" step="${step}"><span>${unit}</span></div>`
    const slider=row.querySelector('input[type=range]')
    const number=row.querySelector('input[type=number]')
    rows.set(key,{slider,number,unit,range:mountRange(slider,lens,session.signal)})
    slider.oninput=()=>edit(key,slider.valueAsNumber)
    number.oninput=()=>{
      const value=number.valueAsNumber
      if (Number.isFinite(value) && value>=min && value<=max) edit(key,value)
    }
    number.onblur=()=>{
      number.value=key==='opacity'?colorParts(draft[mode].tint).opacity:draft[mode][key]
    }
    const section=key==='opacity'?'alpha':['lightAngle','lightIntensity','splay'].includes(key)?'lighting':'optics'
    el(section).append(row)
  }
  el('color').oninput=()=>edit('color',el('color').value)
  for(const radio of root.querySelectorAll('.choice input')){
    radio.onchange=()=>{
      if(radio.name==='compare')before=radio.value==='before'
      else mode=radio.value
      sync()
      paint()
    }
  }
  for (const id of ['reset','suggest']) {
    el(id).onclick=()=>{
      before=false
      draft[mode]={...(id==='suggest'?recommendation:initial)[mode]}
      sync()
      paint()
    }
  }
  // Start on the side that covers less of the glass being tuned, until the person moves the panel.
  function place(){
    if(placed || !targets.length)return
    const covered=['right','left'].map(name=>{
      host.dataset.side=name
      const panel=host.getBoundingClientRect()
      return targets.reduce((sum,node)=>{
        const box=node.getBoundingClientRect()
        const width=Math.min(panel.right,box.right)-Math.max(panel.left,box.left)
        const height=Math.min(panel.bottom,box.bottom)-Math.max(panel.top,box.top)
        return sum+Math.max(0,width)*Math.max(0,height)
      },0)
    })
    host.dataset.side=covered[1]<covered[0]?'left':'right'
  }
  window.addEventListener('resize',place,{signal:session.signal})
  el('dock').onclick=()=>{
    placed=true
    host.dataset.side=host.dataset.side==='left'?'right':'left'
  }
  const fold = hidden=>{
    editor.hidden=hidden
    el('reopen').hidden=!hidden
    host.toggleAttribute('data-folded',hidden)
    el(hidden?'reopen':'fold').focus({preventScroll:true})
  }
  el('fold').onclick=()=>fold(true)
  el('reopen').onclick=()=>fold(false)
  root.addEventListener('keydown',e=>{
    e.stopPropagation()
    if(e.key==='Escape')fold(!editor.hidden)
    if(e.key==='Enter' && e.target.type==='number')e.target.blur()
  })
  el('copy').onclick=async()=>{
    const json=JSON.stringify(settingsPair(draft),null,2)
    try{
      await navigator.clipboard.writeText(json)
      tell('Copied light and dark settings.')
    }catch{
      tell('Select and copy both themes below.')
      fallback.value=json
      fallback.hidden=false
      fallback.focus()
      fallback.select()
    }
  }
  function detach() {
    session.abort()
    lens.dispose()
    finished=true
    cancelAnimationFrame(frame)
    host.remove()
    if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true})
  }
  function cancel() {
    if(finished || saving)return
    detach()
    preview(null,initialMode)
    onCancel?.()
  }
  el('close').onclick=cancel
  el('apply').onclick=async()=>{
    if(saving || finished || before)return
    const pair=settingsPair(draft)
    saving=true
    editor.inert=true
    try{
      paint()
      tell('Applying settings…')
      await save?.(pair,mode)
      detach()
      document.dispatchEvent(new CustomEvent('glascii:apply',{detail:{settings:pair,mode,label}}))
    }catch(error){
      saving=false
      editor.inert=false
      tell('Could not apply. Check the local session or copy your settings.')
      console.error(error)
    }
  }
  sync()
  document.body.append(host)
  try { paint() } catch (error) { detach(); throw error }
  place()
  return { cancel, get settings(){return settingsPair(draft)}, get mode(){return mode} }
}

// Convenience adapter for DOM surfaces that do not already own a Glascii instance.
export function tuneElements({targets,mountGlassLens,options=()=>({}),setTheme,...config}) {
  const nodes = [...new Set(targets)]
  if(!nodes.length || nodes.some(node=>!(node instanceof HTMLElement)))throw Error('Select at least one glass surface')
  const active = new Map()
  function restore(){
    for(const [node,{lens,styles}] of active){
      lens?.dispose()
      for(const [name,value,priority] of styles)node.style.setProperty(name,value,priority)
    }
    active.clear()
  }
  function preview(material,mode){
    setTheme?.(mode)
    if(!material)return restore()
    for(const node of nodes){
      const settings={...material,...options(node,mode)}
      if(active.has(node))active.get(node).lens.update(settings)
      else {
        const saved={styles:['background-image','border-color','box-shadow'].map(name=>
          [name,node.style.getPropertyValue(name),node.style.getPropertyPriority(name)])}
        active.set(node,saved)
        node.style.backgroundImage='none'
        node.style.borderColor='transparent'
        node.style.boxShadow='none'
        saved.lens=mountGlassLens(node,settings)
      }
    }
  }
  const sync=()=>{for(const {lens} of active.values())lens.syncBackdrop()}
  const dispose=()=>{
    window.removeEventListener('scroll',sync,true)
    window.removeEventListener('resize',sync)
    restore()
  }
  const {onCancel}=config
  let tuner
  try{
    tuner=openGlassTuner({...config,targets:nodes,preview,onCancel(){dispose();onCancel?.()}})
  }catch(error){dispose();throw error}
  window.addEventListener('scroll',sync,true)
  window.addEventListener('resize',sync)
  return {tuner,dispose(){tuner.cancel();dispose()},sync}
}
