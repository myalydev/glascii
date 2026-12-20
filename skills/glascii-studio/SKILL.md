---
name: glascii-studio
description: Create editorial motion graphics, product launch reels ("motion shipping"), kinetic typography, and graphic design posters using real refractive Liquid Glass (glascii) in a single self-contained HTML studio file. Designed for non-technical creators, designers, and marketers using ChatGPT, Claude Desktop, or local browsers — zero npm install, zero build tools, instant live refraction, drag-and-drop media, and clean recording/export controls.
---

# Glascii Studio — Liquid Glass Motion Graphics & Graphic Design

Create gallery-grade **motion graphics, launch reels, Instagram posts/stories, kinetic typography, and graphic posters** powered by **real optical SVG refraction** from `glascii` — zero WebGL, zero terminal setup, zero dependencies for the user.

## 1. Who This Is For & How to Communicate

Assume the user is a **designer, marketer, indie maker, or non-technical creator** (e.g., making an Instagram Reel, launch video, or poster from ChatGPT, Claude Desktop, or a browser).

- **Speak like a creative director, not a compiler.** Never ask them to run `npm install`, `vite`, or terminal build commands.
- **Hide optical jargon in user-facing labels and copy.** Translate internal parameters into plain creative controls:
  - Core sliders (always show): `refraction` → **Bend**, `dispersion` → **Prism Edge**, `frost` → **Softness**
  - Optional advanced sliders (only if requested): `depth` → **Glass Thickness**, `lightAngle` → **Light Direction**
- If the user gives a short prompt (e.g., *"make a launch reel for my coffee brand"*), make strong, tasteful default choices immediately and deliver a working piece on the first turn — do not interrogate them with a long questionnaire.

---

## 2. Zero-Setup Delivery Architecture

Always output **one single, self-contained `.html` file** (e.g., `glascii-reel.html` or `glascii-poster.html`) that works immediately when opened in **Chrome, Arc, or Edge** — zero build step, zero bundler.

### Pinned CDN Import (Verified Zero-React ESM)

Import `glascii/core` pinned to an exact version in `<script type="module">` so saved creator files never drift on future package releases:

```html
<script type="module">
  import {
    mountGlassLens,
    supportsGlassLensBackdrop,
  } from 'https://cdn.jsdelivr.net/npm/glascii@0.1.5/dist/core/index.js'
  // Backup CDN if needed: 'https://esm.sh/glascii@0.1.5/core'
</script>
```

### Browser & App Environment Honesty

- **Best experience (Chrome / Arc / Edge / Electron Chromium)**: Full live refraction and 5-tap chromatic dispersion over moving text, video, and graphics via native `backdrop-filter: url(#...)`.
- **Safari / iOS / macOS WebKit apps (e.g. Safari, iOS browsers, ChatGPT macOS app)**: WebKit ignores `backdrop-filter: url(#...)` over arbitrary HTML DOM, **but** supports real inline-SVG optical refraction when `backdrop: bgImgElement` (`HTMLImageElement` only — never `<video>`) is passed to `mountGlassLens(...)`.
  - **CRITICAL WebKit rule**: the `backdrop` path renders an opaque inline-SVG copy of the photo inside the lens, which **hides HTML DOM text underneath the lens**. Pass `backdrop: bgImg` **only** on photo-led posters where the glass sits over photography without crossing DOM typography.
  - For kinetic typography sweeps, video reels, or glass crossing text over photos, omit `backdrop` (WebKit keeps the clean bevel path) and display a quiet, dismissible 1-line note in the studio bar (outside the artboard): *"Open this file in Chrome, Arc, or Edge for full live glass refraction over moving text & video."*
  - **Automatic renderer switching**: in default `renderer: 'auto'` mode, updating `backdrop` (or `backdropScene`) via `lens.update({ backdrop })` automatically transitions Safari and Firefox between `'safari'` bevels and `'backdrop'` inline-SVG refraction.
- **Sandboxed AI previews (Claude Desktop Artifacts / ChatGPT Canvas)**: Sandboxed iframes may block external CDN scripts. Always give the user the single `.html` file to save and double-click in Chrome. **Never silently downgrade to fake CSS `backdrop-filter: blur()` and present it as real Glascii refraction.**

---

## 3. Aesthetic Direction & Anti-Slop Rules (Mandatory)

**Core principle: Let the optical glass carry the color and spectacle.** Real 5-tap chromatic dispersion and curved rim refraction look extraordinary over restrained, high-contrast typography and calm photography — and look cheap over busy neon gradients.

### Approved Visual Directions

Pick the direction that fits the user's subject (default to **Editorial Gallery** or **Studio Obsidian** if unspecified):

1. **Editorial Gallery (Light)**
   - Canvas: warm stone/limestone `#F4F2ED` or studio paper `#F7F6F2`
   - Ink: deep charcoal `#111214`, secondary muted stone `#6B6861`
   - Details: `1px` architectural hairlines (`rgba(17, 18, 20, 0.12)`), generous 35–45% negative space.
2. **Studio Obsidian (Dark)**
   - Canvas: matte gallery black `#0B0C0F` or deep slate `#101218`
   - Ink: crisp off-white `#F4F4F5`, secondary cool grey `#8B909C`
   - Details: subtle architectural hairline grid (`rgba(255, 255, 255, 0.05)`), ultra-subtle monochrome radial studio key light — no neon glows.
3. **Photography / Film First**
   - Full-bleed high-contrast photography or video (either user-provided or clean local drop-in).
   - At most a whisper-soft edge scrim (`rgba(10, 12, 16, 0.28)`) behind white typography so the image breathes.

### Typography, Fonts & Composition Guardrails

- **Web fonts**: load Google Fonts via `<link rel="stylesheet" href="...&display=swap">` with clean system fallbacks (`Georgia, serif` / `-apple-system, sans-serif`), and `await document.fonts.ready` before fitting display type and mounting lenses.
- **Optical margin alignment**: optically align oversized display type to the margin grid and inspect italic glyphs (e.g., italic numerals like `2` or `f`) so left-leaning serifs/feet do not overhang past the margin.
- **Proportion glass to content**: size a sweep bar to `~1.1×–1.25×` the height of the typography block it crosses (avoid giant empty bars over blank canvas that read like flat cards).
- **Tune dispersion to canvas contrast**: on light editorial canvases (dark ink on stone/paper), keep `dispersion` in `0.6–0.8` so edges refract cleanly without harsh saturated speckles.
- **Clamp motion inside the artboard**: clamp combined `dragOffset + sweepAmplitude` strictly within the artboard bounds so the lens never slides off-canvas.

### Hard Bans (Never Generate)

- **NO neon AI-slop gradients**: no glowing purple/magenta/cyan mesh blobs, no `#ff00ff` / `#00ffff` / `#7c3aed` cyber orbs, no rainbow gradient text.
- **NO visual clutter**: maximum **2 font families** per piece (e.g., `Instrument Serif` + `Inter`, or `Inter` + `Geist Mono`) and maximum **3 text elements** (eyebrow/tag, main display headline, short footer/caption) on the artboard.
- **NO heavy drop shadows or emoji soup**: use crisp hairline specular rims and soft, grounded ambient shadow (`0 24px 60px rgba(0,0,0,0.18)`).
- **NO frantic bouncing animations**: use calm, Apple-keynote / Braun editorial pacing — smooth sweeps (`5s–9s`), gentle ease-out reveals (`cubic-bezier(0.22, 1, 0.36, 1)`), and restrained micro-motion.

---

## 4. Five Curated Archetypes

Choose the archetype that best matches the user's request:

| Archetype | Best For | Default Format | Motion & Glass Choreography |
| :--- | :--- | :--- | :--- |
| **1. Glass Sweep Reveal** | Motion shipping, launch videos, title drops | `16:9` or `9:16` | A tall vertical or wide horizontal `Prism` glass bar (`~1.1×–1.25×` type height) glides smoothly across oversized tight-tracked typography (`translate3d`), bending every letter with crisp prismatic edges as it passes. |
| **2. Sculptural Lens Poster** | Instagram posts, graphic design, album/event art | `4:5` or `1:1` | High-contrast Swiss typography or full-bleed photo with 1–2 draggable/resizable sculptural `Prism`/`Clear` glass shapes resting asymmetrically over a focal detail. |
| **3. Kinetic Type Through Lens** | Instagram Reels, TikTok, editorial loops | `9:16` | Calm, oversized editorial text lines drift continuously behind a stationary floating glass lens centered in the frame — hypnotic, loopable, minimal. |
| **4. Motion Shipping Showcase** | Product launches, UI feature drops | `16:9` or `4:5` | Clean product/UI frame on a quiet studio backdrop with staggered `Clear`/`Frost` glass callout pills entering on deliberate beats (`0.0s`, `0.5s`, `1.0s`). |
| **5. Editorial Manifesto Card** | Carousel covers, quote graphics, Stories | `4:5` or `1:1` | Generous margins, crisp serif statement, hairline metadata footer, and a subtle frosted refractive glass ribbon anchoring the layout. |

---

## 5. Built-In Creator Studio Shell

Every generated `.html` file MUST wrap a native-pixel **Artboard** inside a quiet `#0E0F12` viewport with a minimal, collapsible floating toolbar at the bottom so non-technical users can refine and export without touching code:

1. **Aspect Ratio Switcher & Scaling**:
   - Lay out the artboard at its exact native pixel size (`1080×1920` for `9:16`, `1080×1350` for `4:5`, `1080×1080` for `1:1`, `1920×1080` for `16:9`) and fit it to the browser viewport using `transform: scale(var(--fit))` on the artboard wrapper (keeps optical refraction geometrically exact at any window size). Dispose and remount the lens whenever switching aspect ratios.
2. **Direct On-Canvas Editing**:
   - Click any headline or caption directly on the artboard (`contenteditable="true"`, `spellcheck="false"`) to rewrite copy live.
   - Drag any glass lens directly on the artboard (`pointerdown`/`pointermove` via `translate3d`, clamped inside artboard bounds); drag its subtle corner handle to resize (`sliceMaps: true`, `splay: 0` allows map reuse on compatible resizes).
   - **Drop or pick local photo/video**: support both drag-and-drop onto the stage and a **"Media"** button (`<input type="file" accept="image/*,video/*">`) loaded locally via `URL.createObjectURL` — no server uploads; user media stays strictly local (only the initial CDN script and Google Fonts load from the network).
3. **Plain-Language Look Controls**:
   - 3 presets: **Clear**, **Prism**, **Frost**.
   - 3 compact sliders: **Bend** (`refraction`: `0..1`), **Prism Edge** (`dispersion`: `0..1`), **Softness** (`frost`: `0..24`).
4. **Motion Controls** (for animated pieces):
   - **Play / Pause** (`Space`), **Replay** (`R`), **Speed** (`0.5×`, `1×`, `1.5×`).
5. **Clean Recording & Export (Honest, Zero Broken Exports)**:
   - **Record View (`H` key or "Clean View" button)**: hides all studio UI chrome and centers the pure artboard at maximum viewport fit — ready for 60 fps screen recording (macOS `Cmd+Shift+5`, Screen Studio, CleanShot X) or crisp native screenshot. Show a tiny 2-second toast *"Press H to show controls"* that fades out completely.
   - **Optional 1-Click WebM Clip Capture (Chrome)**: use `navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, preferCurrentTab: true })` + Region Capture (`CropTarget.fromElement(artboardEl)` when available) + `MediaRecorder` (`video/webm;codecs=vp9`). Specify a sensible default clip length (e.g. two full sweeps / 8 s) with automatic stop, allow `Esc` to stop early, and tell the user that captured pixel resolution equals the on-screen artboard size (enter Clean View `H` + full-screen browser for sharpest output).
   - **CRITICAL — NEVER use `html2canvas` or `dom-to-image`**: those libraries cannot rasterize native Chromium SVG `backdrop-filter: url(#...)` and silently export flat, broken rectangles. Never ship a broken "Download PNG" button backed by `html2canvas`.

---

## 6. Optical & Performance Engineering Rules (Under the Hood)

Profile on the target device and use these techniques to reduce work during motion.

1. **Per-frame animation uses `transform: translate3d(...) scale(...)` ONLY.** Never animate `left`, `top`, `width`, or `height` inside `requestAnimationFrame` — `glascii` measures untransformed layout geometry so `translate3d` sweeps run without changing map geometry. (Interactive pointer corner-resizing of the lens box is fine when `sliceMaps: true` and `splay: 0`.)
2. **Always set `sliceMaps: true` and `splay: 0`** on large or resizable lenses so Chromium uses analytical 9-slice compression on compatible resizes.
3. **Never break the Backdrop Root.** Ensure NO ancestor between the artboard background/typography and the glass lens sets `opacity < 1`, `filter`, `mask-image`, `clip-path`, `mix-blend-mode`, `backdrop-filter`, or `isolation: isolate` (animate `transform` / `visibility` instead of parent `opacity` wrappers).
4. **Unify lighting across every lens.** Explicitly override `lightAngle: -42` on every lens (the `clear` and `frost` presets default to `-45`) so all specular rims feel physically lit by one studio key light.
5. **Tune glass thickness for high-resolution artboards.** Because artboards run at poster/video scale (`1080px`+), use slightly deeper bevels than small UI buttons:
   - Hero / Sweep lens (`Prism`): `refraction: 1`, `depth: 36–46`, `dispersion: 0.65–0.8` (light canvas) or `0.85–0.95` (dark/photo canvas), `frost: 0.5–1.5`, `lightAngle: -42`, `lightIntensity: 0.92`, `tint: 'rgba(255, 255, 255, 0.04)'`
   - Editorial panel (`Clear`): `refraction: 0.85`, `depth: 26–34`, `dispersion: 0.45`, `frost: 1–2`, `lightAngle: -42`, `lightIntensity: 0.85`, `tint: 'rgba(255, 255, 255, 0.06)'`
   - Frosted ribbon / callout (`Frost`): `refraction: 0.72`, `depth: 24–30`, `dispersion: 0.3`, `frost: 10–16`, `lightAngle: -42`, `lightIntensity: 0.78`, `tint: 'rgba(255, 255, 255, 0.14)'`
6. **Clean lifecycle.** Call `lens.dispose()` before re-mounting a lens (on aspect-ratio or media-mode changes) and revoke old `URL.createObjectURL` media blobs when the user swaps backgrounds.

---

## 7. Minimal Reference Pattern

```js
import {
  mountGlassLens,
  supportsGlassLensBackdrop,
} from 'https://cdn.jsdelivr.net/npm/glascii@0.1.5/dist/core/index.js'

await document.fonts.ready

const artboardEl = document.getElementById('artboard')
const lensEl = document.getElementById('sweep-lens')
const lens = mountGlassLens(lensEl, {
  preset: 'prism',
  refraction: 1,
  depth: 40,
  dispersion: 0.75,
  frost: 0.8,
  splay: 0,
  lightAngle: -42,
  lightIntensity: 0.94,
  radius: 48,
  sliceMaps: true,
  tint: 'rgba(255, 255, 255, 0.04)',
})

// Frame-rate-independent smooth sweep (identical speed on 60 Hz & 120 Hz screens)
let playing = true
let speed = 1
let dragX = 0
let phase = 0
let lastNow = performance.now()

function tick(now) {
  const dt = Math.min((now - lastNow) / 1000, 0.05)
  lastNow = now
  if (playing) phase += dt * 0.8 * speed

  const maxOffset = Math.max(0, (artboardEl.offsetWidth - lensEl.offsetWidth) / 2 - 24)
  const rawX = dragX + Math.sin(phase) * Math.min(260, maxOffset)
  const x = Math.max(-maxOffset, Math.min(maxOffset, rawX))
  lensEl.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
```

For full technical parameter documentation, see `https://glascii.dev/llms-full.txt`.
