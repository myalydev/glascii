# glascii

[![npm version](https://img.shields.io/npm/v/glascii)](https://www.npmjs.com/package/glascii)
[![license: MIT](https://img.shields.io/npm/l/glascii)](./LICENSE)
[![gzip size](https://img.shields.io/bundlejs/size/glascii?externals=react&label=gzip)](https://bundlejs.com/?q=glascii&config=%7B%22esbuild%22%3A%7B%22external%22%3A%5B%22react%22%5D%7D%7D)
[![llms.txt](https://img.shields.io/badge/docs-llms.txt-blue)](https://glascii.dev/llms.txt)

https://github.com/user-attachments/assets/ea5ca8d4-4fbd-48c1-90e5-8f4ad879ce1f

Refractive Apple-style Liquid Glass for the web — compiled to plain SVG `<filter>` and CSS `backdrop-filter`. Zero WebGL and zero runtime dependencies. The full build measures about 33.6 KB gzip with esbuild minification and React external.

[**Interactive Playground**](https://glascii.dev) · [**Live Benchmarks**](https://glascii.dev/compare) · [**Docs**](https://glascii.dev/docs) · [**Components**](https://glascii.dev/components)

---

## Highlights

- **Zero WebGL, zero dependencies (`~33.6 KB` gzip)** — bends real HTML text, buttons, inputs, text selection, and video while scrolling smoothly, with no Three.js setup and no browser WebGL canvas limits.
- **Responsive controls** — reuse compatible slice maps, update tint without rebuilding the scene, and move optical baking to a shared worker for busy pages.
- **Works in every modern browser** — full live-DOM refraction in Chrome, Edge, Arc, and Brave; real photo refraction in Safari, iOS, and Firefox with a `backdrop` image; and clean curved glass highlights over any DOM (never a broken flat grey box).
- **Wide-gamut color** — grey and alpha carry displacement separately to avoid RGB channel mixing on Display-P3 screens.
- **Smooth prism edge refraction** — real curved optical bending and subtle rainbow fringes along glass rims, without harsh detached red/blue ghosts.

## Install

```bash
npm i glascii
```

To install the [Glascii developer skill](./skills/glascii/SKILL.md) for your coding agent in this project, run the following command from the project folder. It selects the skill and accepts the installer defaults for detected agents.

```bash
npx skills add myalydev/glascii -s glascii -p -y
```

Try “Make my floating toolbar glass.” Your agent opens Glascii Studio on your page, a temporary panel with compact glass sliders. Compare the original, adjust light and dark settings, then choose Apply. Your agent transfers the values into your component and removes the panel. [See the tuning workflow](./skills/glascii/references/tuning.md).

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

For a loading button, let your request own the loading state. Set `disabled` to prevent a second submission. Use `lensDisabled` only to turn off the glass effect.

```tsx
import { Glass, type GlassProps } from 'glascii'

type SubmitProps = Omit<GlassProps<'button'>, 'as' | 'type' | 'ref'> & {
  loading: boolean
}

export function Submit({ loading, disabled, children, ...props }: SubmitProps) {
  return (
    <Glass {...props} as="button" type="submit" disabled={disabled || loading} aria-busy={loading}>
      {loading ? 'Saving…' : children}
    </Glass>
  )
}
```

The [components gallery](https://glascii.dev/components) provides 13 interactive HTML + JS and React examples built with the same optical engine.

### Vanilla DOM / Vue / Svelte / Solid / Astro (zero React import)

```ts
import { mountGlassLens } from 'glascii/core'

const lens = mountGlassLens(element, { preset: 'prism', refraction: 0.9, dispersion: 0.7, sliceMaps: true })
lens.update({ frost: 6 }) // Keep existing geometry and maps.
// Dispose when the component unmounts.
lens.dispose()
```

## Performance in an app

- **Static cards** can use `variants: ['full']` to mount just the full-quality Chromium filter.
- **Long feeds** can opt into `lazy: true` or `<Glass lazy>`. Keep the first screen eager. Offscreen items accept updates immediately and start once near the viewport. A fast jump can reach a lens before it is ready. Use `await lens.refresh()` to prepare a known destination. Scrolling away keeps the lens mounted, so virtualize very long lists and dispose removed rows.
- **Dragging** can temporarily reduce work on native SVG and on inline image or scene backdrops. Keep the default Chromium variants. Call `lens.setMotion('lens')` to keep refraction and highlights without color separation, `'refraction'` for bending without highlights, or `'frost'` for blur alone. Restore full quality with `lens.setMotion(null)` on release, cancellation and lost pointer capture. React can control the same tiers through `motion`. With the CSS bevel overlay, any motion tier stretches the installed maps during a layout resize. Clear the tier on release or cancellation to bake the final dimensions. Call `refresh()` to force an intermediate update.
- **Dispersion controls** can call `lens.update({ dispersion })` on the same handle. Native and image-backed SVG filters reuse the baked maps. Changing the number of color samples replaces the affected filter.
- **Resizable bars and panels** benefit from `sliceMaps: true` with `splay: 0`. Reuse requires compatible pixel pitch, fixed corners and a stretchable run on each changed axis. A new size can require fresh maps, particularly at fractional densities. Image-backed SVG also needs to redraw its scene. The CSS overlay uses separate bevel maps.
- **Resizing pills and circles** with `splay: 0`, round corners and no inner shadows keeps native and inline SVG aligned with the current box. Use a large radius for pills and a square box with `border-radius: 50%` for circles. During a resize the bevel thickness is approximate. Glascii reuses the nearest available map and bakes the exact dimensions after layout settles. Call `refresh()` to request an exact bake immediately.
- **Moving lenses** can use transforms without changing layout size. Call `lens.syncBackdrop()` once per animation frame while an inline backdrop moves relative to the lens, including on scroll. Avoid mounting a new lens for every pointer event.
- **WebKit motion** automatically uses Canvas 2D for eligible unfrosted lenses such as `prism`. Leave `motion` unset to keep device resolution, all dispersion samples, highlights, shade and tint. The photo must be readable by Canvas and opaque across the sampling area. Image overlays and plain, single-line ASCII text with `textLength` and `lengthAdjust="spacingAndGlyphs"` can move with it. Text antialiasing and color rounding can differ during motion. A shifted baseline, unsupported text or a transparent area temporarily switches the lens to inline SVG. Stationary lenses, complex scenes and sliced maps also use SVG.
- **Drag preparation** runs after the first paint for one eligible visible lens per WebKit document. Set the `draggable` attribute or use a `grab`, `grabbing` or `move` cursor at mount to let Glascii prepare the optical maps for reuse during dragging.
- **Web components and frames** should mount after the host enters its final document or shadow root. Glascii keeps SVG definitions and overlay styles in that tree. Dispose and remount when moving the host to another tree.
- **Repeated elements** share the default baker. Glascii also shares a single resize observer per document. For many unique shapes, use one custom worker baker per app or view. Dispose each handle on unmount, then dispose the custom baker when its last consumer is gone.
- **Updates** merge partial values in `handle.update()`. Removing a React prop resets it to its preset or default. Changing renderer, baker, identifier, URL strategy, slicing or SVG variants recreates the affected renderer. In auto mode a late image or scene can switch a fallback lens to inline SVG. Use `lensDisabled` to defer mounting until the image is available.

Automatic updates report failures through `onBakeError` or the console. Use `await lens.refresh()` to retry explicitly. It rejects on failure and returns false for superseded work or an unmeasurable host.

## Presets & Browser Support

| Preset | Profile | Best for |
| :--- | :--- | :--- |
| `clear` | Crisp refractive bevel (`refraction: 0.85`, `dispersion: 0.4`, `frost: 1`) | Navbars, buttons, floating toolbars |
| `prism` | High-dispersion rim (`refraction: 1`, `dispersion: 0.95`, `frost: 0`) | Switches, sliders, video HUDs, hero lenses (the `glascii.dev` hero pairs `preset="prism"` with `saturation={1.24}`) |
| `frost` | Soft frosted interior (`refraction: 0.72`, `dispersion: 0.3`, `frost: 14`) | Cards, notifications, sheets over busy imagery |

| Engine | `lens.renderer` | Rendering pipeline |
| :--- | :--- | :--- |
| Chrome, Edge, Arc, Brave (desktop & Android) | `'svg'` | Native `backdrop-filter: url(#filter)` refraction over live DOM, 5-tap dispersion, 9-slice resize |
| Safari, iOS Safari, Firefox + `backdrop` or `backdropScene` | `'backdrop'` | Inline-SVG optical refraction & 5-tap dispersion clipped to corners |
| Safari, iOS Safari, Firefox over arbitrary DOM | `'safari'` | Zero-child-DOM curved specular bevel & live frost via shared Constructable Stylesheet |

## Comparison

| | glascii | Shared-Canvas WebGL | Naive RGB SVG | CSS `blur()` |
| :--- | :--- | :--- | :--- | :--- |
| WebGL contexts | `0` | 1 shared (per-element hits 16-context / 8 on iOS cap) | `0` | `0` |
| Live DOM & scroll | Native compositor (Chromium) | Cannot read live DOM; needs rect polling | Live DOM (Chromium); heavy per-box bitmaps | Blur only |
| Displacement packing | Grey + alpha or separate opaque maps | Shader-defined | RGB channels | None |
| Live resize | Reuses compatible analytical slices | Polling / FBO realloc | Full SDF bake | CSS layout |
| Safari / iOS / Firefox | Inline-SVG (`backdrop`) or 0-DOM specular bevel | 8-context iOS cap | Ignored (flat grey) | Blur only |

<details>
<summary><strong>Props &amp; options reference</strong></summary>

| Prop | Type | Default | Behavior |
| :--- | :--- | :--- | :--- |
| `preset` | `'clear' \| 'prism' \| 'frost'` | `undefined` | Base material preset; explicit props override individual fields |
| `refraction` | `number` | `0.8` | `0..1` inward optical bend along the bevel |
| `depth` | `number` | `20` | `1..100` refracting bevel width in CSS px |
| `dispersion` | `number` | `0.5` | `0..1` chromatic spread (one tap near zero, five above 1.5 px separation, otherwise three) |
| `frost` | `number` | `4` | `0..100` pre-refraction CSS blur (`0.42 px` per unit) |
| `lightAngle` | `number` | `-45` | `-180..180` specular rim light angle in degrees |
| `lightIntensity` | `number` | `0.8` | `0..1` brightness of the additive 1 px specular rim |
| `splay` | `number` | `0` | `0..1` radial interior curvature (`0` keeps 9-slice active) |
| `radius` | `number \| CornerRadii` | CSS `border-radius` | Uniform px, `999` for pills, or per-corner radii |
| `cornerShape` | `'round' \| 'squircle' \| 'bevel'` | `'round'` | Circular arc, continuous superellipse, or chamfer |
| `ellipse` | `boolean` | `false` | Inscribed ellipse for oval lenses and circles. Use a large radius for pills. |
| `lazy` | `boolean` | `false` | Start once within 256 CSS px of the viewport. Falls back to eager mounting without `IntersectionObserver` |
| `preserveGradients` | `boolean` | `true` | Blend full-intensity 5-tap samples before extracting colors (across native DOM, `backdrop` photos, and `backdropScene` content) and feed decoded backdrop photos directly to the inline SVG filter. Pass `false` for pre-weighted 8-bit taps. Updates in place without rebaking maps. |
| `sliceMaps` | `boolean` | `false` | Reuse eligible SVG atlases when size changes preserve the sampling grid |
| `displacementStrips` | `boolean` | `false` | With `sliceMaps`, encode repeated rows and columns separately for frequently resized panels. Adds six small PNGs when both axes qualify. |
| `opaqueBackdrop` | `(href: string) => boolean` | unset | Return true only when the resolved image is opaque and covers the lens throughout its movement. Leave unset for unknown uploads. |
| `saturation` | `number` | `1` | Saturation multiplier for native CSS and inline SVG backdrops |
| `tint` | `string \| null` | preset tint | Surface tint color (`null` disables tinting) |
| `backdrop` | `HTMLImageElement \| null` | `undefined` | Enables inline-SVG refraction in Safari & Firefox |
| `motion` | `'lens' \| 'refraction' \| 'frost' \| null` | `null` | Gesture tier. Glascii also reduces inline SVG work and defers CSS overlay resizing |
| `variants` | `GlassLensFilterVariant[]` | all four | Prebuilt Chromium motion tiers |
| `density` | `number` | device scale clamped to 1–2 | Map samples per CSS pixel. Large values increase pixel count quadratically |
| `orientation` | `GlassLensOrientation` | no transform | Local rotation in degrees and mirror flag |
| `innerShadows` | `GlassLensInnerShadow[]` | none | Inset light and shade for SVG paths |
| `backdropScene` | `GlassLensBackdropScene` | none | Render and synchronize procedural SVG content. Set `resizeInPlace: true` only if `sync` handles resizing without rebuilding the scene markup. |
| `backdropOverlay` | `GlassLensBackdropOverlay` | none | Overlay image and optional bounds |
| `mapUrls` | `'object' \| 'data'` | `'object'` | Use data URLs when required by the host |
| `filterId` | `string` | generated | React filter prefix. Imperative callers use `id` |
| `onBakeError` | `(error: unknown) => void` | console | Handle failures in automatic updates |
| `baker` | `GlassLensBaker` | shared singleton | Custom baker, including off-main-thread Web Worker bakers |
| `as` | `keyof HTMLElementTagNameMap` | `'div'` | React only. Polymorphic host HTML tag |
| `lensDisabled` | `boolean` | `false` | React only. Disables lens mounting without shadowing native `disabled` |

</details>

<details>
<summary><strong>Entrypoints &amp; Web Worker baking</strong></summary>

| Import path | Exports | React required |
| :--- | :--- | :--- |
| `glascii` | `<Glass>`, `mountGlassLens`, `GLASS_PRESETS`, param normalizers | Yes (`>= 18`) |
| `glascii/mount` | Mount and baker APIs with a lazy page fallback | No |
| `glascii/worker` | `serveGlassLensBakes` and worker types without DOM declarations | No |
| `glascii/core` | `mountGlassLens`, `GLASS_PRESETS`, `GlassLensFilter`, `createGlassLensBaker`, `serveGlassLensBakes` | No |
| `glascii/react` | `<Glass>` polymorphic React component | Yes (`>= 18`) |
| `glascii/params` | `GLASS_DEFAULTS`, `normalizeGlassParams`, `parseGlassParams` (`~0.68 KB` gzip) | No |

The two narrow entries below are available starting with 0.1.3. When using npm 0.1.2, both functions are under `glascii/core` and its types require DOM libraries. A split ESM build can keep page baking out of the initial bundle when the worker succeeds. The worker itself is a separate download.

```ts
// glass.worker.ts
import { serveGlassLensBakes } from 'glascii/worker'
serveGlassLensBakes(self)

// app.ts
import { createGlassLensBaker, mountGlassLens } from 'glascii/mount'
const baker = createGlassLensBaker({
  workerFactory: () => new Worker(new URL('./glass.worker.ts', import.meta.url), { type: 'module' }),
})
const lens = mountGlassLens(element, { preset: 'clear', sliceMaps: true, baker })

// At view teardown, after all lenses sharing this baker are done
lens.dispose()
baker.dispose()
```

</details>

<details>
<summary><strong>FAQ</strong></summary>

- **Does glascii need WebGL or Three.js?** No — `0` WebGL contexts and `0` runtime dependencies, using SVG `<filter>` and CSS `backdrop-filter`.
- **Does it work with Next.js App Router & SSR?** Yes. `glascii` and `glascii/react` ship `'use client'`; SSR outputs the plain host element and mounts the lens after hydration.
- **Can I use it with Vue, Svelte, Solid, Astro, or vanilla JS?** Yes — import `mountGlassLens` from `glascii/core` (zero React import).
- **How does it handle Display-P3 monitors?** Grey and alpha keep the displacement axes separate during color conversion. Sliced maps use two opaque grey images.

</details>

## License

MIT © [Aly Yu](https://aly.bio/alyyu)
