---
name: glascii
description: Build and refine refractive Liquid Glass UI surfaces (navigation bars, buttons, sliders, switches, tabs, cards, and media overlays) with glascii in React or vanilla DOM. Use when adding Liquid Glass refraction, chromatic dispersion, optical presets, or cross-browser SVG/CSS glass lenses.
---

# glascii

`glascii` compiles refractive Apple-style Liquid Glass into pure SVG `<filter>` pipelines and CSS — zero WebGL contexts, zero runtime dependencies, Display-P3-immune grey+alpha displacement packing, 5-tap spectral chromatic dispersion in Chromium, and zero-child-DOM specular bevels (or inline-SVG backdrop refraction) in Safari and Firefox.

## Installation

```bash
npm i glascii
```

- **React (18+ / 19+, SSR & Next.js App Router safe):** `import { Glass } from 'glascii'`
- **Vanilla DOM / Svelte / Vue / Solid / Astro (zero React dependency):** `import { mountGlassLens } from 'glascii/core'`
- **Pure optical parameter helpers:** `import { normalizeGlassParams, GLASS_DEFAULTS } from 'glascii/params'`

## Presets

Choose a preset first, then fine-tune individual optical props:

| Preset | Best for | Optical character |
| --- | --- | --- |
| `clear` | Navbars, buttons, floating toolbars | Crisp refractive rim (`refraction: 0.85`, `depth: 22`, `dispersion: 0.4`, `frost: 1`, `lightIntensity: 0.88`) |
| `prism` | Hero lenses, switches, sliders, media controls | High-dispersion chromatic edge (`refraction: 1`, `depth: 30`, `dispersion: 0.95`, `frost: 0`, `lightIntensity: 0.95`) |
| `frost` | Cards, sheets, notifications, overlays over busy imagery | Frosted interior with refractive rim (`refraction: 0.72`, `depth: 22`, `dispersion: 0.3`, `frost: 14`, `lightIntensity: 0.76`) |

## React usage

```tsx
import { Glass } from 'glascii'

export function Navbar({ children }: { children: React.ReactNode }) {
  return (
    <Glass as="nav" preset="clear" radius={999} sliceMaps>
      {children}
    </Glass>
  )
}
```

### Interactive controls

- **Pill / circular buttons:** pass `as="button"` with `radius={999}` (pills) or `ellipse` (perfect circles). Author `style={{ background: 'rgba(...)' }}` tints are preserved automatically.
- **Resizable cards / sheets / toolbars:** pass `sliceMaps` (and keep `splay={0}`) so Chromium uses an analytical 9-slice atlas and stretches cleanly without rebaking on resize.
- **Per-corner CSS radii:** omit `radius` to automatically inherit computed CSS `border-radius` (including asymmetric shapes like `border-radius: 16px 16px 0 0`).
- **Safari / Firefox full refraction over a hero image:** pass `backdrop={imgElement}` (an `HTMLImageElement` behind the glass) to enable inline-SVG optical refraction and dispersion in WebKit and Gecko.

## Vanilla DOM usage

```ts
import { mountGlassLens } from 'glascii/core'

const lens = mountGlassLens(element, {
  preset: 'prism',
  refraction: 0.9,
  dispersion: 0.7,
  frost: 2,
  sliceMaps: true,
})

// Fast-path: updating only `frost` or `saturation` skips map rebaking completely.
lens.update({ frost: 6 })

// Cleanly removes SVG filters, observers, and inline styles.
lens.dispose()
```

## Off-main-thread Web Worker baking (recommended for dense dashboards)

```ts
// glass-worker.ts
import { serveGlassLensBakes } from 'glascii/core'
serveGlassLensBakes(self)
```

```ts
// app.ts
import { createGlassLensBaker, mountGlassLens } from 'glascii/core'

const baker = createGlassLensBaker({
  workerFactory: () => new Worker(new URL('./glass-worker.ts', import.meta.url), { type: 'module' }),
})

const lens = mountGlassLens(element, { preset: 'clear', baker })
```

## Optical parameters

| Prop | Range | Default | Notes |
| --- | --- | --- | --- |
| `refraction` | `0..1` | `0.8` | Inward optical bend strength along the rim |
| `depth` | `1..100` | `20` | Refracting bevel width in CSS px |
| `dispersion` | `0..1` | `0.5` | Chromatic spread; promotes to 5-tap spectral tent past 1.5 px separation |
| `frost` | `0..100` | `4` | Pre-refraction Gaussian blur (`0.42 px` per unit) |
| `lightAngle` | `-180..180` | `-45` | Specular rim light angle in degrees (`0` = top, clockwise) |
| `lightIntensity` | `0..1` | `0.8` | Additive 1 px rim highlight intensity |
| `splay` | `0..1` | `0` | Radial normal curvature (`0` keeps analytical 9-slice eligible) |

## Pitfalls to avoid

1. **Backdrop Root isolation:** avoid placing `opacity < 1`, `filter`, `mask-image`, or `isolation: isolate` on an ancestor between the glass surface and the backdrop you want to refract.
2. **Preserve `splay: 0` for resizable panels:** non-zero `splay` varies normals continuously across the full box and disables analytical 9-slice compression.
3. **Never scale the layout box during press animations:** animate with `transform: scale(...)` rather than changing `width`/`height`; `glascii` measures untransformed layout dimensions so spring transforms never trigger rebakes.
4. **Always dispose imperative lenses:** call `lens.dispose()` when unmounting vanilla DOM nodes so decoded map Blob URLs and shared `<filter>` definitions are released.
