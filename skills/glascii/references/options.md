# Glascii options and performance

| Prop | Type | Default | Range and behavior |
| --- | --- | --- | --- |
| `preset` | `'clear' \| 'prism' \| 'frost'` | `undefined` | Base optical material preset; explicit props override individual fields |
| `refraction` | `number` | `0.8` | `0` to `1`. Inward optical bend along the bevel |
| `depth` | `number` | `20` | `1` to `100`. Refracting bevel width in CSS pixels |
| `dispersion` | `number` | `0.5` | `0` to `1`. Chromatic spread; one tap near zero, 5 above 1.5 px separation, 3 otherwise |
| `frost` | `number` | `4` | `0` to `100`. Pre-refraction native CSS Gaussian blur at 0.42 px per unit |
| `lightAngle` | `number` | `-45` | `-180` to `180`. Specular rim light angle in degrees, clockwise from top |
| `lightIntensity` | `number` | `0.8` | `0` to `1`. Brightness of the additive 1 px specular rim highlight |
| `splay` | `number` | `0` | `0` to `1`. Radial curvature across the interior; `0` keeps 9-slice active |
| `radius` | `number \| CornerRadii` | CSS `border-radius` | Uniform radius in px, `999` for pills, or per-corner radius object |
| `cornerShape` | `'round' \| 'squircle' \| 'bevel'` | `'round'` | Circular arc, continuous superellipse squircle, or chamfered bevel |
| `ellipse` | `boolean` | `false` | Use a square box for circles and a large radius without this option for pills. |
| `lazy` | `boolean` | `false` | Start once within 256 CSS px of the viewport. Falls back to eager mounting without `IntersectionObserver` |
| `preserveGradients` | `boolean` | `true` | Blends full-intensity 5-tap dispersion samples before channel extraction (across native DOM, `backdrop` photos and `backdropScene` content) and feeds decoded `backdrop` photos directly into `<feImage>` (`false` opts out) |
| `sliceMaps` | `boolean` | `false` | Bakes an analytical 9-slice corner atlas for compatible live resizing |
| `displacementStrips` | `boolean` | `false` | With `sliceMaps`, encode repeated rows and columns separately for frequently resized panels. Adds six small PNGs when both axes qualify. |
| `opaqueBackdrop` | `(href: string) => boolean` | unset | Return true only when the resolved image is opaque and covers the lens throughout its movement. Leave unset for unknown uploads. |
| `saturation` | `number` | `1` | CSS backdrop saturation multiplier |
| `tint` | `string \| null` | preset tint | Surface tint color; pass `null` to disable tinting |
| `backdrop` | `HTMLImageElement \| null` | `undefined` | Enables full inline-SVG refraction and dispersion in Safari and Firefox |
| `motion` | `'lens' \| 'refraction' \| 'frost' \| null` | `null` | Gesture tier. Glascii also reduces inline SVG work and defers CSS overlay resizing |
| `baker` | `GlassLensBaker` | shared singleton | Custom baker instance, including off-main-thread Web Worker bakers |
| `as` | `keyof HTMLElementTagNameMap` | `'div'` | React only. Polymorphic host HTML tag |
| `lensDisabled` | `boolean` | `false` | React only. Disables lens mounting without unmounting children (keeps native HTML `disabled` available on form controls) |
| `variants` | `GlassLensFilterVariant[]` | all | Keep full, lens, refraction and frost for interactive surfaces |
| `renderer` | `'auto' \| 'svg' \| 'backdrop' \| 'safari'` | `'auto'` | Override for diagnostics. Forcing svg cannot add browser support |
| `onBakeError` | `(error: unknown) => void` | unset | Reports automatic failures. Handle rejected explicit refresh calls too |
| `density` | number | device pixel ratio capped at 2 | Map resolution multiplier |
| `backdropOverlay` | `{href, bounds?}` | unset | Image URL and optional positioning element inside the inline scene |
| `backdropScene` | `GlassLensBackdropScene` | unset | Supply renderMarkup(width, height, margin) and sync(group, width, height) for a live SVG scene |
| `innerShadows` | `GlassLensInnerShadow[]` | unset | Baked inner shadow layers for Chromium |
| `orientation` | `{rotation, mirrored}` | unset | Local light alignment for transformed surfaces |
| `mapUrls` | `'object' \| 'data'` | `'object'` | Match the site's image policy |
| `id` (DOM), `filterId` (React) | string | generated | Unique SVG filter prefix. React id stays on the host |

## Off-main-thread baking (dense dashboards)

The default baker runs cooperatively on the main thread. For dozens of animated shapes, move baking to a Worker:

```ts
// glass-worker.ts
import { serveGlassLensBakes } from 'glascii/worker'
serveGlassLensBakes(self)

// app.ts
import { createGlassLensBaker, mountGlassLens } from 'glascii/mount'
const baker = createGlassLensBaker({
  workerFactory: () => new Worker(new URL('./glass-worker.ts', import.meta.url), { type: 'module' }),
})
mountGlassLens(element, { preset: 'clear', sliceMaps: true, baker })
```

## Lists and interactions

Keep visible controls eager. Use `<Glass lazy>` or `lazy: true` for rows farther down a feed. The first intersection activates the lens permanently. A direct jump may arrive before the glass appears. Call `refresh()` to start a waiting imperative lens immediately.

Use `setMotion('lens')` for less color processing during a drag or `setMotion('refraction')` to skip the highlights too. Call `setMotion(null)` on release, cancellation and lost pointer capture. Keep all variants for interactive controls. Inline SVG now follows the same motion choices as Chromium. With the CSS bevel overlay, any motion tier stretches the installed maps during a layout resize. Clear the tier on release or cancellation to bake the final dimensions. Call `refresh()` to force an intermediate update.

## Library presets

These are the raw library presets. The components tune each surface separately.

| Preset | Best for | Optical character |
| --- | --- | --- |
| `clear` | Crisp rim | Crisp refractive rim (`refraction: 0.85`, `depth: 22`, `dispersion: 0.4`, `frost: 1`, `lightIntensity: 0.88`) |
| `prism` | High-dispersion effects | High-dispersion chromatic edge (`refraction: 1`, `depth: 30`, `dispersion: 0.95`, `frost: 0`, `lightIntensity: 0.95`; pair with `saturation={1.24}` to match the `glascii.dev` hero lens) |
| `frost` | Heavy blur | Frosted interior with refractive rim (`refraction: 0.72`, `depth: 22`, `dispersion: 0.3`, `frost: 14`, `lightIntensity: 0.76`) |
