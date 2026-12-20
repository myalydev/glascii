---
name: glascii
description: Build and refine refractive Apple-style Liquid Glass UI (navbars, tab bars, pill buttons, sliders, switches, cards, sheets, media overlays) with glascii in React, Next.js, or framework-agnostic DOM. Use when adding Liquid Glass refraction, chromatic dispersion, optical presets, or Safari/iOS/Firefox-safe glass surfaces without WebGL.
---

# glascii

Glascii uses SVG filters and native CSS with zero runtime dependencies. Grey and alpha keep displacement channels separate on wide-gamut displays.

## Install and import

```bash
npm i glascii
```

| Import path | Use for | React |
| --- | --- | --- |
| `glascii` | `<Glass>`, `mountGlassLens`, `GLASS_PRESETS`, parameter normalizers | **Required, 18+.** Ships `'use client'`; safe in Next.js App Router and SSR |
| `glascii/react` | `<Glass>` only | Required, 18+ |
| `glascii/core` | Full DOM runtime, presets and bakers. Version 0.1.3 also provides `glascii/mount` and `glascii/worker` | No |
| `glascii/params` | `GLASS_DEFAULTS`, `normalizeGlassParams`, `parseGlassParams` | No |

Importing `glascii` without React installed fails with `ERR_MODULE_NOT_FOUND`.

## Presets

Pick a preset first, then override individual props (`<Glass preset="prism" frost={4} />`):

| Preset | Best for | Optical character |
| --- | --- | --- |
| `clear` | Navbars, buttons, floating toolbars | Crisp refractive rim (`refraction: 0.85`, `depth: 22`, `dispersion: 0.4`, `frost: 1`, `lightIntensity: 0.88`) |
| `prism` | Hero lenses, switches, sliders, media controls | High-dispersion chromatic edge (`refraction: 1`, `depth: 30`, `dispersion: 0.95`, `frost: 0`, `lightIntensity: 0.95`; pair with `saturation={1.24}` to match the `glascii.dev` hero lens) |
| `frost` | Cards, sheets, notifications over busy imagery | Frosted interior with refractive rim (`refraction: 0.72`, `depth: 22`, `dispersion: 0.3`, `frost: 14`, `lightIntensity: 0.76`) |

## Browser pipeline

Read the active renderer from `lens.renderer`. In 0.1.3, auto mode re-evaluates when the backdrop becomes available.

| Engine | `lens.renderer` | What renders |
| --- | --- | --- |
| Chrome, Edge, Arc, Brave (desktop and Android) | `'svg'` | `backdrop-filter: url(#filter)` refraction of live DOM, 3/5-tap dispersion, specular rim, 9-slice live resize |
| Safari, iOS, Firefox with `backdrop` or `backdropScene` | `'backdrop'` | Inline-SVG refraction and 5-tap dispersion of that image and/or procedural SVG scene, clipped to the corners |
| Safari, iOS, Firefox over arbitrary DOM | `'safari'` | Curved specular bevel and live frost on `::before`/`::after`, 0 child nodes; live DOM is not displaced |

## Vanilla DOM, Vue, Svelte, Solid, Astro

```ts
import { mountGlassLens } from 'glascii/core'

const lens = mountGlassLens(element, { preset: 'prism', refraction: 0.9, sliceMaps: true })
lens.update({ frost: 6 }) // reuses maps when geometry is unchanged
lens.dispose() // releases SVG filters, Blob URLs, observers, inline styles
```

Mount in the framework's client-only hook (Vue `onMounted`, Svelte/Solid `onMount`, an Astro client `<script>`), call `lens.update()` on prop changes and `lens.dispose()` on unmount. Never call `mountGlassLens` during SSR.

## Production recipes (React)

**Pill CTA button.** `as="button"` keeps native button semantics; author `style.background` tints are preserved.

```tsx
import { Glass } from 'glascii'

export function CtaButton({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return (
    <Glass as="button" type="button" preset="clear" radius={999} className="cta" onClick={onClick}>
      {children}
    </Glass>
  )
}
// CSS: .cta { padding: 12px 22px; transition: transform 160ms ease } .cta:active { transform: scale(0.96) }
```

Use `ellipse` instead of `radius` for perfectly circular icon buttons. Native `disabled` forwards straight to the underlying `<button>` while `lensDisabled` controls optical lens mounting independently.

**Sticky navbar or tab bar.** Width tracks the viewport, so use `sliceMaps` (with the default `splay: 0`) to reuse maps on compatible width changes.

```tsx
<Glass as="nav" preset="clear" radius={999} sliceMaps className="navbar">
  {links}
</Glass>
// CSS: .navbar { position: sticky; top: 12px; z-index: 10 }
```

For a bottom tab bar or sheet with asymmetric corners, omit `radius` and set CSS `border-radius: 16px 16px 0 0`; per-corner radii are read from computed style.

**Frosted card over imagery.** In Chromium the card refracts live DOM anyway; `backdrop` gives Safari, iOS and Firefox real refraction of the photo.

```tsx
import { useState } from 'react'
import { Glass } from 'glascii'

export function PhotoCard({ src, alt, children }: { src: string; alt: string; children: React.ReactNode }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  return (
    <figure className="photo">
      <img ref={setImg} src={src} alt={alt} />
      <Glass preset="frost" backdrop={img} lensDisabled={!img} className="photo-card">
        {children}
      </Glass>
    </figure>
  )
}
// CSS: .photo { position: relative } .photo-card { position: absolute; inset: auto 16px 16px; border-radius: 20px }
```

In `auto` mode (`0.1.3+`), supplying or clearing `backdrop` or `backdropScene` after mount automatically switches Safari, iOS and Firefox between `'safari'` and `'backdrop'`. Passing `lensDisabled={!img}` is optional when you want to defer mounting until the image ref attaches. Keep the card and image in the same positioned container. If the card moves relative to the image (slide-in, drag, parallax), `<Glass>` exposes no lens handle: call `mountGlassLens` in a `useEffect` instead and call `lens.syncBackdrop()` after each move.

## Converting existing CSS glass

- Delete the surface's old `background`, `backdrop-filter` and `border`: `tint` owns the fill and `frost` the blur (`frost` ≈ old blur px ÷ 0.42).
- Entrances: animate `transform` and `visibility`, never ancestor `opacity`; replace `filter: drop-shadow()` with `box-shadow`.
- Tell the user what iPhone gets: glass over arbitrary live DOM (navbars, pills) shows curved bevels and frost, not displacement; surfaces supplied a `backdrop` image or procedural `backdropScene` refract via inline SVG.

## Props and options

| Prop | Type | Default | Range and behavior |
| --- | --- | --- | --- |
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
| `lazy` | `boolean` | `false` | Start once within 256 CSS px of the viewport. Falls back to eager mounting without `IntersectionObserver` |
| `preserveGradients` | `boolean` | `true` | Blends full-intensity 5-tap dispersion samples before channel extraction (across native DOM, `backdrop` photos and `backdropScene` content) and feeds decoded `backdrop` photos directly into `<feImage>` (`false` opts out) |
| `sliceMaps` | `boolean` | `false` | Bakes an analytical 9-slice corner atlas for compatible live resizing |
| `saturation` | `number` | `1` | CSS backdrop saturation multiplier |
| `tint` | `string \| null` | preset tint | Surface tint color; pass `null` to disable tinting |
| `backdrop` | `HTMLImageElement \| null` | `undefined` | Enables full inline-SVG refraction and dispersion in Safari and Firefox |
| `motion` | `'lens' \| 'refraction' \| 'frost' \| null` | `null` | Gesture tier. Glascii also reduces inline SVG work and defers CSS overlay resizing |
| `baker` | `GlassLensBaker` | shared singleton | Custom baker instance, including off-main-thread Web Worker bakers |
| `as` | `keyof HTMLElementTagNameMap` | `'div'` | React only. Polymorphic host HTML tag |
| `lensDisabled` | `boolean` | `false` | React only. Disables lens mounting without unmounting children (keeps native HTML `disabled` available on form controls) |

## Off-main-thread baking (dense dashboards)

The default baker runs cooperatively on the main thread. For dozens of animated shapes, move baking to a Worker:

```ts
// In 0.1.3 import the service from glascii/worker and the app APIs
// from glascii/mount. The following imports remain compatible with 0.1.2.
// glass-worker.ts
import { serveGlassLensBakes } from 'glascii/core'
serveGlassLensBakes(self)

// app.ts
import { createGlassLensBaker, mountGlassLens } from 'glascii/core'
const baker = createGlassLensBaker({
  workerFactory: () => new Worker(new URL('./glass-worker.ts', import.meta.url), { type: 'module' }),
})
mountGlassLens(element, { preset: 'clear', sliceMaps: true, baker })
```

## Lists and interactions in 0.1.3

Keep visible controls eager. Use `<Glass lazy>` or `lazy: true` for rows farther down a feed. The first intersection activates the lens permanently. A direct jump may arrive before the glass appears. Call `refresh()` to start a waiting imperative lens immediately.

Use `setMotion('lens')` for less color processing during a drag or `setMotion('refraction')` to skip the highlights too. Call `setMotion(null)` on release, cancellation and lost pointer capture. Keep all variants for interactive controls. Inline SVG now follows the same motion choices as Chromium. With the CSS bevel overlay, any motion tier stretches the installed maps during a layout resize. Clear the tier on release or cancellation to bake the final dimensions. Call `refresh()` to force an intermediate update.

## Pitfalls

1. **Backdrop Root isolation:** no `opacity < 1`, `filter`, `mask-image`, `clip-path`, `mix-blend-mode`, `backdrop-filter`, `isolation: isolate` (or `will-change` on these) on the glass host or any ancestor between it and the content it should refract.
2. **Glass inside glass:** a glass host is itself a Backdrop Root in Chromium, so a glass pill inside a glass navbar refracts only the navbar's layer. Keep nested controls plain, or make them siblings.
3. **Keep `splay: 0` on resizable panels:** non-zero `splay` disables the 9-slice atlas, so `sliceMaps` stops helping.
4. **Animate presses with `transform: scale(...)`,** never `width`, `height` or `padding`: glascii measures the untransformed layout box, so transforms never rebake.
5. **Wrong import path:** non-React code importing `glascii` pulls in React; use `glascii/core`.
6. **Late backdrop** — in `auto` mode (`0.1.3+`), supplying `backdrop` or `backdropScene` after mount switches the renderer automatically; use `lensDisabled={!img}` if you prefer to wait until the image ref exists (or for `0.1.2` compatibility).
7. **Always dispose imperative lenses:** call `lens.dispose()` on unmount to release Blob URLs and shared `<filter>` definitions.

More: API reference https://glascii.dev/llms-full.txt · live benchmarks https://glascii.dev/compare
