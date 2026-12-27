# Changelog

All notable changes to `glascii` are documented in this file.

## [0.1.8] - 2026-12-26

- Keep WebKit motion smooth when consecutive scroll frames report the same position. Changes to the text still appear on those frames, and the lens returns to SVG when movement stops.

## [0.1.7] - 2026-12-26

- Accelerate dragging and scrolling in Safari and WebKit for eligible image-backed lenses. Canvas 2D reuses the optical maps at device resolution, including all five dispersion samples for Prism.
- Keep image overlays and simple single-line SVG text aligned with the photo during motion. Call `syncBackdrop()` once per animation frame while the lens and backdrop move relative to each other.
- Use inline SVG at rest and for unsupported scenes, shifted text and transparent areas. Acceleration resumes automatically when the image and scene are eligible again.

## [0.1.6] - 2026-12-22

- Keep pill and circle lenses aligned during live resizes in native and inline SVG. Compatible shapes reuse a preview during the gesture and bake the exact size when layout settles.
- Add optional `displacementStrips` for two-axis slice maps. Compatible inline lenses can resize in place, and full maps remain available if a strip fails to decode.
- Add an `opaqueBackdrop` callback to skip redundant alpha work on known opaque images. Translucent backgrounds and blurred lenses retain coverage and highlight masks.
- Consolidate the developer tools into the `glascii` skill. It includes a local tuning panel, component examples and separate light and dark settings. The standalone `glascii-studio` skill is no longer bundled.
- Update the non-React examples to use `glascii/core` and document the one-tap dispersion case.

## [0.1.5] - 2026-12-20

- Enable `preserveGradients` by default in `<Glass>` and `mountGlassLens`: blend 5-tap chromatic samples at full dynamic range across native DOM, `backdrop` photos, and procedural `backdropScene` content, and feed decoded `backdrop` photos directly into the inline SVG `<filter>` (`<feImage>`). Pass `preserveGradients: false` to use pre-weighted 8-bit taps.
- Preserve coverage alpha across 3-tap and 5-tap chromatic recombination and unlit specular rim regions so translucent scenes and images keep consistent opacity across dispersion levels.
- Fade exterior corner spandrels smoothly to neutral between `1.5 px` and `4.5 px` outside the rounded SDF boundary (retaining the `1.5 px` antialiasing bleed) across displacement, rim lighting, and `plus-lighter` / `plus-darker` inner shadows to reduce corner bleed during asynchronous radius reductions.
- Align inline-SVG clipping with `bevel` and `squircle` corner shapes where supported, resolve circular geometry on square `ellipse: true` lenses without requiring explicit CSS `border-radius`, handle unloaded or broken `backdrop` images cleanly, accept `undefined` option resets under TypeScript `exactOptionalPropertyTypes`, and roll back failed scene updates transactionally while cancelling superseded pending bakes.

## [0.1.4] - 2026-12-14

- Include the original TypeScript files referenced by the JavaScript and declaration maps in the npm package.
- Keep the last working scene when an inline backdrop update fails. Report the error and allow a retry.
- Refresh the lens when React changes a CSS corner radius without resizing the host.
- Run cleanup functions returned by React 19 callback refs.
- Allow React wrappers to forward optional lens props and DOM callers to pass an optional backdrop with TypeScript's `exactOptionalPropertyTypes`.
- Restore the host's inline styles and their priorities when removing or switching renderers, including changes made while the lens was mounted.

## [0.1.3] - 2026-12-13

- Keep inline glass attached across React label changes and restore the previous scene if a custom sync fails.
- Apply deferred options on reveal, track border-box changes and preserve authored background updates.
- Resolve computed image edge offsets and prevent automatic ID collisions between bundled copies.
- Reduced map generation work on uniform straight edges and removed redundant timers between page PNG encodes.
- Shared resize observation per document. SVG definitions and CSS overlay rules now follow the lens into web components and same-origin frames at mount.
- During an explicit motion tier, CSS overlays keep the installed maps through a resize and request the final size when the tier clears.
- Added opt-in `lazy` mounting for long lists in React and imperative integrations. `refresh()` starts a waiting lens immediately.
- Extended motion tiers to inline SVG backdrops. Dispersion updates reuse native and image-backed SVG filters when the sample count stays the same.
- Decoupled cached results from outstanding bakes so a busy worker can no longer delay an unrelated cache hit.
- Added `glascii/mount` for lightweight browser integrations, `glascii/worker` for strict worker projects and `onBakeError` for automatic updates.
- Fixed stale asynchronous replacements, retry behavior, tint and pseudo-element ownership, React prop resets, and lighting and shadow invalidation.
- Preserved sampling geometry on fractional resize, enabled compatible one-axis reuse and reduced redundant map generation, stylesheet updates and SVG reconstruction.
- Auto mode now follows backdrop availability. Changing renderer configuration updates the existing handle and reinstalls the renderer when necessary.

## [0.1.2] - 2026-12-08

### Fixed
- Renamed `<Glass>`'s optical-mount toggle prop from `disabled` to `lensDisabled` so native HTML `disabled` forwards cleanly to `<Glass as="button" disabled>` and other form controls without being shadowed.

### Added
- Added `skills/glascii-studio/SKILL.md` for non-technical creators building single-file Liquid Glass motion graphics, launch reels, and editorial posters over CDN.
- Upgraded `skills/glascii/SKILL.md` with the full 19-prop reference, 3-tier `lens.renderer` truth table, production React/DOM recipes, and Backdrop Root conversion rules.
- Added root `llms.txt` (included in npm package `files`) and expanded npm discovery keywords.

### Docs
- Streamlined `README.md` with badges, comparison matrix, and collapsible reference sections (props, entrypoints, Web Worker baking, FAQ).

## [0.1.1] - 2026-12-08

### Fixed
- Prevent `ResizeObserver`'s initial mount callback in `mountGlassLens` from needlessly cancelling an in-flight initial bake when element dimensions have not changed.

### Docs
- Updated README to highlight the zero-WebGL optical rendering engine architecture, pipeline comparison link, and live 50 fps refraction demo.

## [0.1.0] - 2026-12-08

### Added
- **`<Glass>` React component** (`glascii` / `glascii/react`): polymorphic (`as` prop), SSR & Next.js App Router safe (`'use client'`), ref-forwarding, auto-synced `borderRadius`, and optional `react >= 18` peer dependency.
- **`mountGlassLens` imperative runtime** (`glascii/core`): zero-dependency DOM mounting with automatic Chromium SVG filter / Safari inline-SVG backdrop / Safari & Firefox zero-child-DOM bevel routing, computed per-corner CSS `border-radius` reading, `ResizeObserver` updates, 0 ms frost fast-path, and analytical 9-slice live stretching.
- **Built-in presets** (`GLASS_PRESETS`, `resolveGlassParams`): `clear`, `prism`, and `frost`.
- **Full low-level core export** (`glascii/core`): `GlassLensFilter`, `GlassLensSafariOverlay`, `GlassLensBackdropHost`, `createGlassLensBaker`, `serveGlassLensBakes`, `createGlassLensLiveStretch`, SDF field/slice/SVG primitives, and `glascii/params`.
- **Agent Skill** (`skills/glascii/SKILL.md`): ready for `npx skills add myalydev/glascii`.
- **Test suite & CI**: unit and SSR tests via `bun test`, strict TypeScript checks, and Biome linting.
