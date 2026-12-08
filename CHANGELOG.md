# Changelog

All notable changes to `glascii` are documented in this file.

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
