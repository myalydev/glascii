# Contributing to glascii

Thank you for your interest in contributing to `glascii`.

## Setup

`glascii` uses [Bun](https://bun.sh) for development, testing, and demo bundling, with zero runtime dependencies in the published package.

```bash
bun install
bun run check   # run typecheck (TS), Biome lint, and bun test
bun run build   # compile library to dist/
bun run test:package  # compile strict consumers against the packed tarball
bunx playwright install chromium webkit firefox
bun run test:browser  # exercise real canvas, worker, DOM and React updates
bun run test:tuner    # exercise the developer skill and local tuning panel
```

The browser runner uses Node 20+ and a temporary loopback server. Run individual engines with `bun run test:browser webkit firefox`. Playwright is a development dependency. Check actual mobile hardware separately for rendering changes.

## Guidelines

- Keep `glascii` free of runtime dependencies (`dependencies` must remain empty; `react` stays an optional peer dependency).
- Ensure `bun run check` and `bun run build` pass with zero errors or warnings before opening a PR.
- Add or update tests in `tests/` when changing optical math, SVG markup, or runtime lifecycle behavior.
- Avoid introducing `Backdrop Root` regressions (e.g., `opacity < 1`, `filter`, or `isolation: isolate` on glass hosts) and test both Chromium and WebKit/Gecko fallback paths.
