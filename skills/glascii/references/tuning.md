# Tune glass inside a running product

Use this workflow every time you add or change glass, even when the user only asks to make something glass. The [main skill](../SKILL.md#start-with-the-live-panel) lists the few exceptions. Keep the real component live, with its children, events, surrounding content and scrolling intact. Avoid recreating the app in a sandbox.

## 1. Choose a starting point

Pick the closest catalog surface (`button`, `bar`, `panel`, `menu`, `notice`, `volume` or `thumb`). Inspect the real backdrop, size and text. Give a one-sentence recommendation, e.g. “I’d keep the toolbar nearly clear and increase frost slightly where the map labels pass behind it.” Set your suggested values in both themes. If the product has a single theme, open the panel on Dark for white text or Light for dark text. Start at the catalog tints and treat those as upper bounds for ordinary glass. Improve contrast through frost, local backdrop exposure or foreground contrast before adding tint.

One surface uses one target. Repeated controls of the same kind can share the same material and panel. Only include the elements requested. Keep geometry, image references and interaction state separate from the shared optical values.

## 2. Start a temporary session

Start the project's local dev server first. From this skill's directory, run the following in a background terminal you control, replacing the origin and using a fresh output path outside the repository.

```sh
node scripts/session.mjs http://127.0.0.1:5173 /tmp/my-toolbar-selection.json
```

The first line is a temporary module URL. Use the **exact origin** of the page, including port. The receiver accepts one pair of materials from that origin, prints the result and exits after Apply. It refuses overwrites and expires after an hour. Without a path it writes only to the terminal. Stop it on cancellation.

Load the module from a temporary client-only hook in the local preview. Use an explicit opt-in such as `?tune=toolbar` and the project's development guard. Never publish that hook. Load controls once with `await kit.loadGlassControls(core)`, where `core` is the project's own `glascii/core` module. Without an argument it imports the published module from jsDelivr. The panel's sliders are native range inputs with a glass grip. No separate UI library is needed.

Restricted previews that block jsDelivr need the `core` argument. If loopback imports are unavailable, use the local [tuner module](../assets/tuner.mjs) without the receiver and keep [range.mjs](../assets/range.mjs) beside it. Wire `save` to a local project callback or use Copy settings before Apply. Without a save callback, Apply keeps the preview and emits `glascii:apply` on document, with `detail.settings` and `detail.mode`. A browser preview alone cannot modify the source.

## 3. Attach to the component

For an existing DOM surface that has **no lens yet**, use the installed `mountGlassLens` and the printed URL. This example targets one toolbar. For a group pass a scoped list of elements instead.

```js
import * as core from 'glascii/core'

const kit = await import(/* @vite-ignore */ sessionURL)
await kit.loadGlassControls(core)
const handle = kit.tuneElements({
  targets: [toolbar],
  mountGlassLens: core.mountGlassLens,
  label: 'Map toolbar',
  kind: 'bar',
  mode: 'light',
  suggested: { light: { frost: 3 }, dark: { frost: 2 } },
  options: node => ({ backdrop: node.closest('figure')?.querySelector('img') ?? null, sliceMaps: true }),
  save: kit.saveSettings,
})
```

On a plain HTML page without npm, import `core` from the pinned jsDelivr URL in the main skill instead of `'glascii/core'`. Leave the component's original CSS in place while tuning, so Before stays exact. The preview hides the old fill, border and shadow. Delete them after Apply.

Supply `setTheme(mode)` to preview the app's actual themes. Preserve and restore its original theme on cleanup. The adapter clears decorative paint temporarily, keeps border dimensions, and updates the same lenses. Call `handle.sync()` for app-driven movement and `handle.dispose()` on teardown. For unmounted or replaced targets, dispose and bind again.

For **React, an existing lens or a custom control**, keep one owner of the optics. Use `openGlassTuner` with the same label, kind, mode, suggested and save fields, plus `preview(material, mode)`. Pass `current: {light, dark}` for existing settings. These are numeric Glascii options with an explicit `rgba(r,g,b,a)` tint, without a preset, CSS variables or DOM references. Resolve existing tokens to actual values first. Missing fields use the catalog settings.

```js
const tuner = kit.openGlassTuner({
  label: 'Trip cards',
  kind: 'panel',
  mode: initialTheme,
  current,
  suggested: { light: { frost: 7 }, dark: { frost: 5 } },
  preview(material, mode) {
    setPreviewTheme(mode)
    setDraft(material)
  },
  save: kit.saveSettings,
})
```

Spread the draft onto each existing Glass component, or call `lens.update(draft)`. A null draft means Before or Cancel. Render the original options and CSS exactly, including the unmodified component if it had no glass. Never mount a second lens. Keep backdrop and geometry props per target. In React, guard async startup against unmount, run the hook once and call `tuner.cancel()` during cleanup. Keep recommendations independent of the slider state so editing cannot restart the panel.

## 4. Hand over and finish

- Open the preview where the user can interact with it. The panel starts on whichever side covers less of the targets, including on phones. Pass `targets` to `openGlassTuner` for the same placement, or `side` to choose it yourself. Confirm the target is visible.
- Explain briefly that Before and After compare the original with the draft, Light and Dark keep separate settings, Reset restores the starting values for this theme, and Use suggestion recalls the agent’s values. Copy settings includes both themes.
- Wait for the person's Apply or explicit selection. Do not press Apply on their behalf. Keep the preview running while they choose. A failed handoff leaves the panel open. Cancel restores the original appearance and makes no selection.
- After Apply, read the received values. They hold `light`, `dark` and `mode`, the theme on screen at Apply. For a product with a single theme use only the `mode` set. Merge them into the component's normal props, material or theme tokens. Retain existing geometry, accessibility and browser-specific backdrop setup. Remove the temporary import, flag, controls, callback and any local copies. Stop the receiver. Reload without the tuner, verify the chosen appearance and interactions, and check the production bundle for leftover preview code.
