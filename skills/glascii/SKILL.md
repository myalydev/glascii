---
name: glascii
description: Build and refine refractive Apple-style Liquid Glass UI (navbars, tab bars, pill buttons, sliders, switches, cards, sheets, media overlays) with glascii in React, Next.js, or framework-agnostic DOM. Opens a live tuning panel on the user's own page whenever glass is added or changed. Use for live in-product glass tuning, visual before/after comparisons, Liquid Glass refraction, chromatic dispersion, optical presets, or Safari/iOS/Firefox-safe glass surfaces without WebGL.
---

# glascii

## Start with the live panel

**Always open Glascii Studio when you add or change glass.** The user does not need to ask for it. It is the bundled floating panel that lets them adjust the glass on their own page before you save the values.

1. **Prepare the component.** Choose the closest catalog settings below as your suggestion. Keep unrelated UI intact.
2. **Open the panel on their actual page.** Follow [live tuning](references/tuning.md). Load the bundled panel with your suggestion already showing. Never rebuild it for each project.
3. **Tell them it is ready.** Give the link and one sentence on what you suggest. Let them adjust and press Apply.
4. **Save and clean up.** Write the applied values into the component, remove the panel and [check the result](#check-the-result).

Surfaces of the same kind share one material and one panel. Tune them together while preserving each instance's geometry and behavior. For different kinds, open one panel at a time, starting with the most visible.

**Skip the panel only when** the user declines it, gives exact values, or nobody can use a browser, such as in an unattended run. Then write the suggested or given values directly and offer to open the panel later. Fixes that leave the look of the glass unchanged do not need it.

## Fit the project

Start with the nearest [Glascii component](https://glascii.dev/components). Match its glass while retaining the project's typography, layout, shapes, spacing, interactions and identity. Apply the material only to requested surfaces.

- **Remove the previous material.** Clear solid backgrounds, colored strokes, painted gradients, inset borders and duplicate blur on the glass host. Compensate for border width with padding if needed. Keep real focus rings, forced-color boundaries and validation cues.
- **Let the backdrop supply the color.** Keep brand accents in content, icons or meaningful states. Avoid tinting glass with the old fill, even when the project uses bright colors. Use neutral buttons by default. Reserve colored glass for an explicit request.
- **Use the optical rim.** No permanent colored outline or stacked rings. If separation is weak, try the catalog's soft exterior shadow and a faint neutral highlight. See [surface details](references/components.md#edges-and-contrast).

**Adding a control?** Check the [13 ready-made components](https://glascii.dev/components) before writing new interaction logic. Use the named standalone export to avoid the framed demo. For a switch start with [GlassSwitch.tsx](https://glascii.dev/files/GlassSwitch.tsx) or [glascii-toggle.js](https://glascii.dev/files/glascii-toggle.js). Inspect the download and adapt its public props. These files are separate from package exports. See [all downloads](references/components.md) for the others. Reuse existing controls when only the material changes.

## Install and import

Respect the lockfile and existing compatible versions. For a new install use the project's package manager, e.g. `npm i glascii@0.1.5`.

- React 18+ and Next.js use `import { Glass } from 'glascii'`. Put hooks and event handlers in a client component. Keep the page server-rendered where possible.
- DOM and other frameworks use `glascii/core` without React. The root entry requires React.
- Plain HTML needs no npm. Add a module script to the existing page, using its selectors:

```html
<script type="module">
  import { mountGlassLens } from 'https://cdn.jsdelivr.net/npm/glascii@0.1.5/dist/core/index.js'
  for (const surface of document.querySelectorAll('[data-glass]')) {
    mountGlassLens(surface, {
      refraction: 0.85, depth: 16, frost: 0.5, dispersion: 0.12, splay: 0,
      lightAngle: -42, lightIntensity: 1, saturation: 1.3,
      tint: 'rgba(255,255,255,0.08)', sliceMaps: true,
    })
  }
</script>
```

## Match the component glass

Use these component settings for ordinary UI. Each pair is **light / dark** by backdrop. Tint is white opacity. Treat these values as upper bounds for ordinary glass. Shared settings are `dispersion: 0.12`, `splay: 0`, `lightAngle: -42`, `lightIntensity: 1`. Pass tint explicitly and clear any CSS fill on the host.

| Surface | Refraction | Depth (px) | Frost | Tint | Saturation |
| --- | --- | --- | --- | --- | --- |
| Neutral button (angle −45°) | .85 / 1 | 16 / 18 | .5 | 4% / 0% | 1.3 / 1.2 |
| Bar, field, chip, track | .85 / 1 | 16 / 18 | .5 | 8% / 0% | 1.3 / 1.15 |
| Card, panel | .85 / 1 | 20 / 22 | 4 | 24% / 3% | 1.4 / 1.15 |
| Menu | .85 / 1 | 16 / 18 | 2 | 16% / 0% | 1.3 / 1.15 |
| Notification | .85 / 1 | 16 / 18 | 3 | 20% / 2% | 1.3 / 1.15 |
| Held thumb (dispersion .25) | .94 | 15 | 0 | 2% | 1.1 |

1. Place the rim over existing detail. Flat fields reveal little bending. Check at actual size and reduce depth and refraction for small controls so the bevel stays outside labels.
2. Increase frost gradually when detail competes with text, especially while scrolling. Tune refraction for a visible, clean bend. Lower dispersion if rainbow fringes appear. Keep the center translucent.
3. Choose contrasting text per surface and check the darkest and brightest crop. Keep text shadows subtle and local to the glass. When necessary, adjust the image exposure beneath the content. Avoid solving legibility with a milky, opaque or strongly colored panel. On dark backgrounds, keep blacks deep.

```tsx
import { Glass } from 'glascii'

export function Navbar({ links }: { links: React.ReactNode }) {
  return (
    <Glass as="nav" className="navbar" sliceMaps
      refraction={0.85} depth={16} frost={0.5} dispersion={0.12}
      lightAngle={-42} lightIntensity={1} saturation={1.3} tint="rgba(255,255,255,0.08)">
      {links}
    </Glass>
  )
}
```

Use the native `disabled` attribute for interaction and `lensDisabled` for optics.

## Browser pipeline

Read the active renderer from `lens.renderer`. Auto mode re-evaluates when the backdrop becomes available.

| Engine | `lens.renderer` | What renders |
| --- | --- | --- |
| Chrome, Edge, Arc, Brave (desktop and Android) | `'svg'` | `backdrop-filter: url(#filter)` refraction of live DOM, adaptive dispersion, specular rim, 9-slice live resize |
| Safari, iOS, Firefox with `backdrop` or `backdropScene` | `'backdrop'` | Inline-SVG refraction and dispersion of that image and/or procedural SVG scene, clipped to the corners |
| Safari, iOS, Firefox over arbitrary DOM | `'safari'` | Curved specular bevel and live frost on `::before`/`::after`, 0 child nodes; live DOM is not displaced |

## Vanilla DOM, Vue, Svelte, Solid, Astro

```ts
import { mountGlassLens } from 'glascii/core'

const lens = mountGlassLens(element, {
  refraction: 1, depth: 18, frost: 0.5, dispersion: 0.12, splay: 0,
  lightAngle: -42, lightIntensity: 1, saturation: 1.15, tint: 'transparent', sliceMaps: true,
})
lens.update({ frost: 6 }) // reuses maps when geometry is unchanged
lens.dispose() // releases SVG filters, Blob URLs, observers, inline styles
```

Mount in the framework's client-only hook (Vue `onMounted`, Svelte/Solid `onMount`, an Astro client `<script>`), call `lens.update()` on prop changes and `lens.dispose()` on unmount. Never call `mountGlassLens` during SSR.

## React card over a photo

Pass the image element as `backdrop` for inline SVG refraction on Safari, iOS and Firefox. Chromium refracts the live DOM.

```tsx
'use client'
import { Glass } from 'glascii'
import { useState } from 'react'

export function PhotoCard({ src, alt, children }: { src: string; alt: string; children: React.ReactNode }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  return (
    <figure className="photo">
      <img ref={setImg} src={src} alt={alt} />
      <Glass backdrop={img} lensDisabled={!img} className="photo-card"
        refraction={1} depth={22} frost={4} dispersion={0.12}
        lightAngle={-42} lightIntensity={1} saturation={1.15} tint="rgba(255,255,255,0.03)">
        {children}
      </Glass>
    </figure>
  )
}
// CSS: .photo { position: relative } .photo-card { position: absolute; inset: auto 16px 16px; border-radius: 20px; color: white; background: transparent; border: 0 }
```

In `auto` mode, supplying or clearing `backdrop` or `backdropScene` after mount automatically switches Safari, iOS and Firefox between `'safari'` and `'backdrop'`. Passing `lensDisabled={!img}` is optional when you want to defer mounting until the image ref attaches. Keep the card and image in the same positioned container. If the card moves relative to the image (slide-in, drag, parallax), `<Glass>` exposes no lens handle: call `mountGlassLens` in a `useEffect` instead and call `lens.syncBackdrop()` after each move.

On WebKit, check the photo **before the first scroll**. Temporarily hide the underlying image with `visibility: hidden` in a test and restore it. If the inline lens shows only tint until movement, check image loading and alignment, then compare `preserveGradients: false` on the affected lens. Keep the default elsewhere and check dark gradients for banding.

## Pitfalls

1. **Backdrop Root isolation:** no `opacity < 1`, `filter`, `mask-image`, `clip-path`, `mix-blend-mode`, `backdrop-filter`, `isolation: isolate` (or `will-change` on these) on the glass host or any ancestor between it and the content it should refract.
2. **Glass inside glass:** a glass host is itself a Backdrop Root in Chromium, so a glass pill inside a glass navbar refracts only the navbar's layer. Keep nested controls plain, or make them siblings.
3. **Keep `splay: 0` on resizable panels:** non-zero `splay` disables the 9-slice atlas, so `sliceMaps` stops helping.
4. **Animate presses with `transform: scale(...)`,** never `width`, `height` or `padding`: glascii measures the untransformed layout box, so transforms never rebake.

## Check the result

Build and typecheck with the project's tools. Compare with the component at desktop and mobile sizes on light, dark and colorful backdrops. Check WebKit on a cold load. Reject colored borders, heavy tints and gray casts. Check focus, keyboard, tap, mid-drag, release, cancellation and scrolling where relevant. A draggable switch should follow the pointer and change once on release. Preserve accessible labels and reduced motion settings. Tell the user which surfaces actually refract on iPhone and which use a bevel.

For raw library presets, the full props table, worker setup, lazy lists and gesture tiers, see [options and performance](references/options.md).
