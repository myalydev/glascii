# glascii

[![npm version](https://img.shields.io/npm/v/glascii)](https://www.npmjs.com/package/glascii)
[![license: MIT](https://img.shields.io/npm/l/glascii)](./LICENSE)
[![gzip size](https://img.shields.io/bundlejs/size/glascii?externals=react&label=gzip)](https://bundlejs.com/?q=glascii&config=%7B%22esbuild%22%3A%7B%22external%22%3A%5B%22react%22%5D%7D%7D)
[![llms.txt](https://img.shields.io/badge/docs-llms.txt-blue)](https://glascii.dev/llms.txt)

https://github.com/user-attachments/assets/443afb7e-03ff-450c-8379-1d5a0574aae6

Refractive Apple-style Liquid Glass for the web — compiled to plain SVG `<filter>` and CSS `backdrop-filter`. Zero WebGL, zero runtime dependencies, `~23 KB` gzip.

[**Interactive Playground**](https://glascii.dev) · [**Live Benchmarks**](https://glascii.dev/compare) · [**Engineering Deep Dive**](https://glascii.dev/blog)

---

## Highlights

- **Zero WebGL, zero dependencies (`~23 KB` gzip)** — bends real HTML text, buttons, inputs, text selection, and video while scrolling smoothly, with no Three.js setup and no browser WebGL canvas limits.
- **Smooth 60–120 fps performance** — responsive navbars, sheets, and cards resize fluidly without stuttering or re-baking heavy maps; changing `frost` or `saturation` is instant (`0 ms`), and optional Web Worker baking keeps busy pages off the main thread.
- **Works in every modern browser** — full live-DOM refraction in Chrome, Edge, Arc, and Brave; real photo refraction in Safari, iOS, and Firefox with a `backdrop` image; and clean curved glass highlights over any DOM (never a broken flat grey box).
- **No sideways shift on Mac screens** — naive SVG glass filters drift up to `9.7 px` off-center on Display-P3 displays; glascii stays locked at `0.0 px` drift.
- **Smooth prism edge refraction** — real curved optical bending and subtle rainbow fringes along glass rims, without harsh detached red/blue ghosts.

## Install

```bash
npm i glascii
```

Install the agent skills (`glascii` for React/DOM UI + `glascii-studio` for single-file motion graphics & posters) for Claude Code, Cursor, Codex, and Antigravity:

```bash
npx skills add myalydev/glascii
```

## Quick start

### React (`'use client'`, Next.js App Router & SSR safe)

```tsx
import { Glass } from 'glascii'

export function Navbar({ children }: { children: React.ReactNode }) {
  return (
    <Glass as="nav" preset="clear" refraction={0.9} dispersion={0.7} radius={999} sliceMaps>
      {children}
    </Glass>
  )
}
```

`<Glass>` supports polymorphic `as` tags (`button`, `nav`, `label`), forwards refs and native HTML props (including `id` and `<button disabled>`), preserves `style.background`, and reads per-corner CSS `border-radius` when `radius` is omitted.

### Vanilla DOM / Vue / Svelte / Solid / Astro (zero React import)

```ts
import { mountGlassLens } from 'glascii/core'

const lens = mountGlassLens(element, { preset: 'prism', refraction: 0.9, dispersion: 0.7, sliceMaps: true })
lens.update({ frost: 6 }) // updates CSS directly in 0 ms — no rebake
lens.dispose()
```

## Presets & Browser Support

| Preset | Profile | Best for |
| :--- | :--- | :--- |
| `clear` | Crisp refractive bevel (`refraction: 0.85`, `dispersion: 0.4`, `frost: 1`) | Navbars, buttons, floating toolbars |
| `prism` | High-dispersion rim (`refraction: 1`, `dispersion: 0.95`, `frost: 0`) | Switches, sliders, video HUDs, hero lenses |
| `frost` | Soft frosted interior (`refraction: 0.72`, `dispersion: 0.3`, `frost: 14`) | Cards, notifications, sheets over busy imagery |

| Engine | `lens.renderer` | Rendering pipeline |
| :--- | :--- | :--- |
| Chrome, Edge, Arc, Brave (desktop & Android) | `'svg'` | Native `backdrop-filter: url(#filter)` refraction over live DOM, 5-tap dispersion, 9-slice resize |
| Safari, iOS Safari, Firefox + `backdrop` image | `'backdrop'` | Inline-SVG optical refraction & 5-tap dispersion clipped to corners |
| Safari, iOS Safari, Firefox over arbitrary DOM | `'safari'` | Zero-child-DOM curved specular bevel & live frost via shared Constructable Stylesheet |

## Comparison

| | glascii | Shared-Canvas WebGL | Naive RGB SVG | CSS `blur()` |
| :--- | :--- | :--- | :--- | :--- |
| WebGL contexts | `0` | 1 shared (per-element hits 16-context / 8 on iOS cap) | `0` | `0` |
| Live DOM & scroll | Native compositor (Chromium) | Cannot read live DOM; needs rect polling | Live DOM (Chromium); heavy per-box bitmaps | Blur only |
| Display-P3 drift | `0.0 px` | `0.0 px` (no live DOM) | Up to `9.7 px` horizontal shift | None |
| Live resize | `0` rebakes (9-slice, `splay: 0`) | Polling / FBO realloc | Rebakes full SDF over Chromium IPC | None |
| Safari / iOS / Firefox | Inline-SVG (`backdrop`) or 0-DOM specular bevel | 8-context iOS cap | Ignored (flat grey) | Blur only |

<details>
<summary><strong>Props &amp; options reference (19 props)</strong></summary>

| Prop | Type | Default | Behavior |
| :--- | :--- | :--- | :--- |
| `preset` | `'clear' \| 'prism' \| 'frost'` | `undefined` | Base material preset; explicit props override individual fields |
| `refraction` | `number` | `0.8` | `0..1` inward optical bend along the bevel |
| `depth` | `number` | `20` | `1..100` refracting bevel width in CSS px |
| `dispersion` | `number` | `0.5` | `0..1` chromatic spread (3 taps `< 1.5 px`, 5 taps `>= 1.5 px`) |
| `frost` | `number` | `4` | `0..100` pre-refraction CSS blur (`0.42 px` per unit) |
| `lightAngle` | `number` | `-45` | `-180..180` specular rim light angle in degrees |
| `lightIntensity` | `number` | `0.8` | `0..1` brightness of the additive 1 px specular rim |
| `splay` | `number` | `0` | `0..1` radial interior curvature (`0` keeps 9-slice active) |
| `radius` | `number \| CornerRadii` | CSS `border-radius` | Uniform px, `999` for pills, or per-corner radii |
| `cornerShape` | `'round' \| 'squircle' \| 'bevel'` | `'round'` | Circular arc, continuous superellipse, or chamfer |
| `ellipse` | `boolean` | `false` | Inscribed ellipse SDF for circles and pills |
| `sliceMaps` | `boolean` | `false` | Analytical 9-slice corner atlas for zero-rebake live resize |
| `saturation` | `number` | `1` | CSS backdrop saturation multiplier |
| `tint` | `string \| null` | preset tint | Surface tint color (`null` disables tinting) |
| `backdrop` | `HTMLImageElement \| null` | `undefined` | Enables inline-SVG refraction in Safari & Firefox |
| `motion` | `'lens' \| 'refraction' \| 'frost' \| null` | `null` | Temporary quality tier during high-frequency drag gestures |
| `baker` | `GlassLensBaker` | shared singleton | Custom baker, including off-main-thread Web Worker bakers |
| `as` | `keyof HTMLElementTagNameMap` | `'div'` | React only. Polymorphic host HTML tag |
| `lensDisabled` | `boolean` | `false` | React only. Disables lens mounting without shadowing native `disabled` |

</details>

<details>
<summary><strong>Entrypoints &amp; Web Worker baking</strong></summary>

| Import path | Exports | React required |
| :--- | :--- | :--- |
| `glascii` | `<Glass>`, `mountGlassLens`, `GLASS_PRESETS`, param normalizers | Yes (`>= 18`) |
| `glascii/core` | `mountGlassLens`, `GLASS_PRESETS`, `GlassLensFilter`, `createGlassLensBaker`, `serveGlassLensBakes` | No |
| `glascii/react` | `<Glass>` polymorphic React component | Yes (`>= 18`) |
| `glascii/params` | `GLASS_DEFAULTS`, `normalizeGlassParams`, `parseGlassParams` (`~0.66 KB` gzip) | No |

```ts
// glass.worker.ts
import { serveGlassLensBakes } from 'glascii/core'
serveGlassLensBakes(self)

// app.ts
import { createGlassLensBaker, mountGlassLens } from 'glascii/core'
const baker = createGlassLensBaker({
  workerFactory: () => new Worker(new URL('./glass.worker.ts', import.meta.url), { type: 'module' }),
})
mountGlassLens(element, { preset: 'clear', sliceMaps: true, baker })
```

</details>

<details>
<summary><strong>FAQ</strong></summary>

- **Does glascii need WebGL or Three.js?** No — `0` WebGL contexts and `0` runtime dependencies, using SVG `<filter>` and CSS `backdrop-filter`.
- **Does it work with Next.js App Router & SSR?** Yes. `glascii` and `glascii/react` ship `'use client'`; SSR outputs the plain host element and mounts the lens after hydration.
- **Can I use it with Vue, Svelte, Solid, Astro, or vanilla JS?** Yes — import `mountGlassLens` from `glascii/core` (zero React import).
- **How does it handle Display-P3 monitors?** X is encoded in achromatic grey (`R=G=B`) and Y in alpha (`127..255`), so Chromium's sRGB-to-P3 matrix produces `0.0 px` drift instead of up to `9.7 px`.

</details>

## License

MIT © [Aly Yu](https://aly.bio/alyyu)
