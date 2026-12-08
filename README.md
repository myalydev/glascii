# glascii

https://github.com/user-attachments/assets/11f07905-691a-43e2-818c-f4aab102e0f0

Liquid glass for the web, powered by a zero-WebGL optical rendering engine for product UI, live video overlays, and graphic layouts.

`~23 KB gzip` · `0 runtime dependencies` · `0 WebGL contexts` · `TypeScript`

[**Interactive playground**](https://glascii.dev) · [**Pipeline comparison**](https://glascii.dev/compare) · [**Engineering deep dive**](https://glascii.dev/blog)

---

## Why glascii

WebGL glass libraries hit a hard architectural wall in the browser. Per-element canvases exhaust the 16-context browser limit, while a shared full-screen canvas cannot read live DOM pixels or stay locked to compositor-thread scrolling. Early SVG `backdrop-filter` demos avoid WebGL, yet shift coordinates by up to 9.7 pixels on Display-P3 monitors and stall Chromium inter-process communication on large elements.

`glascii` compiles signed-distance-field optics directly into native browser compositing primitives:

- **Zero WebGL and zero runtime dependencies.** Compiles signed-distance-field displacement, directional Fresnel rim light, and inner shade into compact maps applied through SVG `<filter>` and CSS `backdrop-filter`.
- **Display-P3 color invariance.** Encodes horizontal displacement in achromatic grey where red, green, and blue are equal, and vertical displacement in alpha from 127 to 255. Wide-gamut color matrices produce 0.0 pixels of horizontal shift.
- **5-tap spectral chromatic dispersion.** Evaluates 3 taps below 1.5 pixels of channel separation and promotes to a shared 5-tap spectral tent above 1.5 pixels, eliminating detached red and blue ghosts without an 18-pass cost.
- **Analytical 9-slice resize.** Compresses large `splay: 0` panels into a fixed corner and edge atlas up to 256 times smaller, allowing live resizing at 60 to 120 frames per second with zero rebakes.
- **Cross-browser rendering pipeline.** Uses native `backdrop-filter: url(#filter)` in Chromium, inline-SVG refraction over backdrop images in Safari and Firefox, and zero-child-DOM specular bevels via one shared Constructable Stylesheet for arbitrary DOM in WebKit and Gecko.
- **Framework-agnostic core with SSR support.** Ships a `'use client'` React binding with an optional React 18+ peer dependency alongside a React-free `glascii/core` entrypoint for vanilla DOM, Vue, Svelte, Solid, and Astro.

## Install

```bash
npm i glascii
```

Install the coding-agent skill for Claude Code, Cursor, and Codex to configure glass surfaces automatically:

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

`<Glass>` supports polymorphic host tags through `as` such as `button`, `nav`, or `label`. It forwards refs, preserves `id` and `style.background`, and reads computed CSS `border-radius` per corner — including asymmetric `16px 16px 0 0` bottom sheets — whenever `radius` is omitted.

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

// Updating frost or saturation mutates CSS directly in 0 ms without rebaking maps
lens.update({ frost: 6 })

// Restores inline styles and releases SVG filter and Blob URL leases
lens.dispose()
```

## Presets

| Preset | Optical profile | Recommended surfaces |
| :--- | :--- | :--- |
| `clear` | Crisp refractive bevel with subtle frost at `frost: 1` and `dispersion: 0.4` | Navbars, buttons, floating toolbars |
| `prism` | Strong rim bend and 5-tap spectral fringe at `refraction: 1` and `dispersion: 0.95` | Switches, sliders, video HUDs, hero lenses |
| `frost` | Soft frosted interior with curved refractive edge at `frost: 14` and `refraction: 0.72` | Cards, notifications, sheets over dense copy or imagery |

Explicit props override preset defaults, such as `<Glass preset="prism" frost={4} />`.

## Props and options

`glascii` clamps and normalizes all optical inputs before baking so out-of-range values never produce `NaN` bitmaps or clipped filters.

| Prop | Type | Default | Range and behavior |
| :--- | :--- | :--- | :--- |
| `preset` | `'clear' \| 'prism' \| 'frost'` | `undefined` | Base optical material preset; explicit props override individual fields |
| `refraction` | `number` | `0.8` | `0` to `1`. Inward optical bend along the bevel |
| `depth` | `number` | `20` | `1` to `100`. Refracting bevel width in CSS pixels |
| `dispersion` | `number` | `0.5` | `0` to `1`. Chromatic spread; switches from 3 taps to 5 taps above 1.5 px |
| `frost` | `number` | `4` | `0` to `100`. Pre-refraction native CSS Gaussian blur at 0.42 px per unit |
| `lightAngle` | `number` | `-45` | `-180` to `180`. Specular rim light angle in degrees, clockwise from top |
| `lightIntensity` | `number` | `0.8` | `0` to `1`. Brightness of the additive 1 px specular rim highlight |
| `splay` | `number` | `0` | `0` to `1`. Radial curvature across the interior; `0` keeps 9-slice active |
| `radius` | `number \| CornerRadii` | CSS `border-radius` | Uniform radius in px, `999` for pills, or per-corner radius object |
| `cornerShape` | `'round' \| 'squircle' \| 'bevel'` | `'round'` | Circular arc, continuous superellipse squircle, or chamfered bevel |
| `ellipse` | `boolean` | `false` | Uses an inscribed ellipse signed-distance field for circles and pills |
| `sliceMaps` | `boolean` | `false` | Bakes an analytical 9-slice corner atlas for zero-rebake live resizing |
| `saturation` | `number` | `1` | CSS backdrop saturation multiplier |
| `tint` | `string \| null` | preset tint | Surface tint color; pass `null` to disable tinting |
| `backdrop` | `HTMLImageElement \| null` | `undefined` | Enables full inline-SVG refraction and dispersion in Safari and Firefox |
| `motion` | `'lens' \| 'refraction' \| 'frost' \| null` | `null` | Temporary quality tier during high-frequency drag gestures |
| `baker` | `GlassLensBaker` | shared singleton | Custom baker instance, including off-main-thread Web Worker bakers |
| `as` | `keyof HTMLElementTagNameMap` | `'div'` | React only. Polymorphic host HTML tag |
| `disabled` | `boolean` | `false` | React only. Disables lens mounting without unmounting children |

## Browser support

| Engine target | Rendering pipeline |
| :--- | :--- |
| Chrome, Edge, Arc, and Brave on desktop and Android | Native `backdrop-filter: url(#filter)` SVG refraction, 5-tap chromatic dispersion, specular rim, and 9-slice live resize |
| Safari, iOS Safari, and Firefox with `backdrop` image | Inline-SVG optical refraction and 5-tap dispersion clipped to rounded or asymmetric corners |
| Safari, iOS Safari, and Firefox over arbitrary DOM | Zero-child-DOM curved bevel `backdrop-filter`, directional specular rim, and live interior frost via shared Constructable Stylesheet |

## Off-main-thread Web Worker baking

By default, `mountGlassLens` and `<Glass>` share a cooperative, LRU-cached baker that yields between scanline chunks on the main thread. Applications mounting dozens of independent animated shapes can move field evaluation to a dedicated Web Worker:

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

mountGlassLens(element, { preset: 'clear', sliceMaps: true, baker })
```

## Entrypoints

| Import path | Exported primitives | React peer required |
| :--- | :--- | :--- |
| `glascii` | `<Glass>`, `mountGlassLens`, `GLASS_PRESETS`, parameter normalizers | Optional, 18 or newer |
| `glascii/core` | `mountGlassLens`, `GLASS_PRESETS`, `GlassLensFilter`, `GlassLensSafariOverlay`, `GlassLensBackdropHost`, `createGlassLensBaker`, `serveGlassLensBakes`, SDF and 9-slice compilers | No |
| `glascii/react` | `<Glass>` React component | Yes, 18 or newer |
| `glascii/params` | `GLASS_DEFAULTS`, `normalizeGlassParams`, `parseGlassParams` at ~0.6 KB gzip | No |

## Local development

```bash
bun install
bun run check      # TypeScript typecheck, Biome lint, and Bun test suite
bun run build      # Compile dist/ bundles and type declarations
```

## License

MIT © [Aly Yu](https://aly.bio/alyyu)
