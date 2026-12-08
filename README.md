# glascii

**Refractive Liquid Glass for the web — compiled to pure SVG filters and CSS.**

Zero WebGL contexts. Zero runtime dependencies. Display-P3-immune displacement packing, 5-tap spectral chromatic dispersion, analytical 9-slice resize, and zero-child-DOM specular bevels in Safari & Firefox.

[![npm version](https://img.shields.io/npm/v/glascii?style=flat-square&color=111111)](https://www.npmjs.com/package/glascii)
[![License: MIT](https://img.shields.io/badge/license-MIT-111111?style=flat-square)](./LICENSE)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-111111?style=flat-square)](./package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-111111?style=flat-square)](./tsconfig.json)

[**Interactive Playground → glascii.dev**](https://glascii.dev) · [**Engineering Deep Dive → glascii.dev/blog**](https://glascii.dev/blog)

---

## Why glascii?

Most "liquid glass" libraries mount a WebGL canvas per element or fake frosted blur with static CSS borders. `glascii` compiles real signed-distance-field optics directly into native browser primitives:

- **Zero WebGL, zero runtime deps** — compiles SDF displacement, directional Fresnel rim light, and inner shade into compact PNG maps applied via SVG `<filter>` + CSS `backdrop-filter`.
- **Display-P3-immune** — packs `X` in neutral grey (`R=G=B`) and `Y` in alpha so wide-gamut displays never shift neutral zero-displacement pixels.
- **5-tap spectral chromatic dispersion** — automatically promotes from 3-tap RGB to a 5-tap spectral tent whenever dispersion exceeds `1.5 px`, eliminating red/blue halo artifacts.
- **Analytical 9-slice resize (`sliceMaps`)** — compresses large panels into a tiny corner+edge atlas so dragging or resizing stretches cleanly at 60/120 fps without rebaking.
- **Cross-browser by default** — native `backdrop-filter: url(#filter)` in Chromium, inline-SVG optical refraction over a `backdrop` image in Safari/iOS/Firefox, and zero-child-DOM masked curved bevels + specular rim for arbitrary DOM in WebKit/Gecko.
- **SSR & Next.js App Router ready** — `'use client'` React entrypoint with optional `react >= 18` peer dependency, plus a completely React-free `glascii/core` entrypoint for vanilla DOM, Svelte, Vue, Solid, or Astro.

## Install

```bash
npm i glascii
```

Or install the bundled coding-agent skill:

```bash
npx skills add myalydev/glascii
```

## Quick start

### React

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

`<Glass>` is polymorphic (`as="button"`, `as="nav"`, `as="label"`, etc.), forwards refs, preserves your `id` and `style.background`, and automatically reads computed CSS `border-radius` (including asymmetric corners like `16px 16px 0 0`) when `radius` is omitted.

### Vanilla DOM

```ts
import { mountGlassLens } from 'glascii/core'

const lens = mountGlassLens(element, {
  preset: 'prism',
  refraction: 0.9,
  dispersion: 0.7,
  frost: 2,
  sliceMaps: true,
})

// Updating frost or saturation skips map rebaking (0 ms CSS update in Chromium)
lens.update({ frost: 6 })

// Restores inline styles and releases SVG filter + Blob URL leases
lens.dispose()
```

### Presets

| Preset | Character | Best for |
| --- | --- | --- |
| `clear` | Crisp refractive bevel, subtle frost (`frost: 1`, `dispersion: 0.4`) | Navbars, buttons, floating toolbars |
| `prism` | Strong optical rim bend & 5-tap chromatic fringe (`refraction: 1`, `dispersion: 0.95`) | Switches, sliders, hero lenses, media controls |
| `frost` | Soft frosted interior with curved refractive edge (`frost: 14`, `refraction: 0.72`) | Cards, notifications, sheets over busy imagery |

Every preset can be combined with individual prop overrides (e.g., `<Glass preset="prism" frost={4} />`).

## Props & options

All optical parameters are clamped and normalized upfront — out-of-range inputs never produce `NaN` maps or clipped filters.

| Prop | Type | Default | Range / Notes |
| --- | --- | --- | --- |
| `preset` | `'clear' \| 'prism' \| 'frost'` | — | Base material preset; explicit props override it |
| `refraction` | `number` | `0.8` | `0..1` — inward optical bend along the rim |
| `depth` | `number` | `20` | `1..100` — refracting bevel width in CSS px |
| `dispersion` | `number` | `0.5` | `0..1` — chromatic spread (auto-promotes to 5-tap tent) |
| `frost` | `number` | `4` | `0..100` — pre-refraction Gaussian blur (`0.42 px` per unit) |
| `lightAngle` | `number` | `-45` | `-180..180` — specular rim light direction (`0°` = top, clockwise) |
| `lightIntensity` | `number` | `0.8` | `0..1` — additive 1 px specular rim highlight |
| `splay` | `number` | `0` | `0..1` — radial curvature blend (`0` keeps 9-slice atlas active) |
| `radius` | `number \| CornerRadii` | CSS `border-radius` | Corner radius in px (e.g. `28`, `999` for pills, or per-corner object) |
| `cornerShape` | `'round' \| 'squircle' \| 'bevel'` | `'round'` | Superellipse corner curve (`|x|^n + |y|^n = 1`) |
| `ellipse` | `boolean` | `false` | Inscribed ellipse SDF for circular buttons & pills |
| `sliceMaps` | `boolean` | `false` | Analytical 9-slice atlas for zero-rebake live resizing |
| `saturation` | `number` | `1` | CSS backdrop saturation multiplier |
| `tint` | `string \| null` | preset tint | Surface tint color; pass `null` to disable preset tinting |
| `backdrop` | `HTMLImageElement \| null` | — | Enables full inline-SVG optical refraction in Safari & Firefox |
| `motion` | `'lens' \| 'refraction' \| 'frost' \| null` | `null` | Instant motion degradation tier for heavy drag gestures |
| `baker` | `GlassLensBaker` | shared singleton | Custom baker instance (e.g. backed by a Web Worker) |
| `as` *(React)* | `keyof HTMLElementTagNameMap` | `'div'` | Polymorphic host element tag |
| `disabled` *(React)* | `boolean` | `false` | Temporarily disable lens mounting without unmounting children |

## Browser support

| Browser | Rendering pipeline |
| --- | --- |
| **Chrome / Edge / Arc / Brave** (desktop & Android) | Full native `backdrop-filter: url(#filter)` SVG refraction, 5-tap chromatic dispersion, specular rim, 9-slice live resize |
| **Safari / iOS Safari / Firefox** *(with `backdrop` `<img>`)* | Full inline-SVG optical refraction & 5-tap dispersion clipped to exact rounded/asymmetric corners |
| **Safari / iOS Safari / Firefox** *(general DOM)* | Zero-child-DOM masked curved bevel `backdrop-filter`, directional specular rim, and live interior frost |

## Off-main-thread Web Worker baking

By default, `mountGlassLens` and `<Glass>` share a cooperative, LRU-cached on-page baker that yields between scanline chunks. For pages with many simultaneous animated lenses, offload baking to a Web Worker:

```ts
// glass.worker.ts
import { serveGlassLensBakes } from 'glascii/core'

serveGlassLensBakes(self)
```

```ts
// app.ts
import { createGlassLensBaker, mountGlassLens } from 'glascii/core'

const baker = createGlassLensBaker({
  workerFactory: () =>
    new Worker(new URL('./glass.worker.ts', import.meta.url), { type: 'module' }),
})

mountGlassLens(element, { preset: 'clear', baker })
```

## Entrypoints

| Import | Contents | React required? |
| --- | --- | --- |
| `glascii` | `<Glass>`, `mountGlassLens`, `GLASS_PRESETS`, parameter normalizers | Optional peer dep (`>=18`) |
| `glascii/core` | `mountGlassLens`, `GLASS_PRESETS`, `GlassLensFilter`, `GlassLensSafariOverlay`, `GlassLensBackdropHost`, `createGlassLensBaker`, `serveGlassLensBakes`, SDF & slice primitives | **No** |
| `glascii/react` | `<Glass>` React component | Yes (`>=18`) |
| `glascii/params` | `GLASS_DEFAULTS`, `normalizeGlassParams`, `parseGlassParams` (~0.6 KB gzip) | **No** |

## Local development

```bash
bun install
bun run check      # TypeScript typecheck + Biome lint + Bun test suite
bun run build      # compile dist/
```

## License

MIT © [Aly Yu](https://aly.bio/alyyu)
