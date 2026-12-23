# Component downloads

Choose the closest [live example](https://glascii.dev/components). Download only the file you need. Confirm the response contains source and check the named exports and prop types. Keep the host project's design and accessibility. If a file is unavailable, keep the existing control and mount glass on its surface.

| Component | React | Browser module |
| --- | --- | --- |
| Buttons | [GlassButton.tsx](https://glascii.dev/files/GlassButton.tsx) | [glascii-buttons.js](https://glascii.dev/files/glascii-buttons.js) |
| Toggle | [GlassSwitch.tsx](https://glascii.dev/files/GlassSwitch.tsx) | [glascii-toggle.js](https://glascii.dev/files/glascii-toggle.js) |
| Slider | [GlassSlider.tsx](https://glascii.dev/files/GlassSlider.tsx) | [glascii-slider.js](https://glascii.dev/files/glascii-slider.js) |
| Volume bar | [VolumeBar.tsx](https://glascii.dev/files/VolumeBar.tsx) | [glascii-volume-bar.js](https://glascii.dev/files/glascii-volume-bar.js) |
| Checkbox radio | [GlassChoices.tsx](https://glascii.dev/files/GlassChoices.tsx) | [glascii-checkbox-radio.js](https://glascii.dev/files/glascii-checkbox-radio.js) |
| Filter chips | [FilterChips.tsx](https://glascii.dev/files/FilterChips.tsx) | [glascii-filter-chips.js](https://glascii.dev/files/glascii-filter-chips.js) |
| Segmented control | [SegmentedControl.tsx](https://glascii.dev/files/SegmentedControl.tsx) | [glascii-segmented-control.js](https://glascii.dev/files/glascii-segmented-control.js) |
| Search | [GlassSearch.tsx](https://glascii.dev/files/GlassSearch.tsx) | [glascii-search.js](https://glascii.dev/files/glascii-search.js) |
| Toolbar | [GlassToolbar.tsx](https://glascii.dev/files/GlassToolbar.tsx) | [glascii-toolbar.js](https://glascii.dev/files/glascii-toolbar.js) |
| Share menu | [GlassShareMenu.tsx](https://glascii.dev/files/GlassShareMenu.tsx) | [glascii-share-menu.js](https://glascii.dev/files/glascii-share-menu.js) |
| Toast | [GlassToast.tsx](https://glascii.dev/files/GlassToast.tsx) | [glascii-toast.js](https://glascii.dev/files/glascii-toast.js) |
| Card | [GlassCard.tsx](https://glascii.dev/files/GlassCard.tsx) | [glascii-card.js](https://glascii.dev/files/glascii-card.js) |
| Media player | [GlassMediaPlayer.tsx](https://glascii.dev/files/GlassMediaPlayer.tsx) | [glascii-media-player.js](https://glascii.dev/files/glascii-media-player.js) |

## Edges and contrast

Start with the lens highlight alone. When matching a floating card, the light catalog shadow is `0 12px 32px rgba(8,12,24,.1), 0 2px 6px rgba(8,12,24,.05)`. Dark mode uses .26 and .13 alpha. If you need a little more edge light, use a single translucent white inset highlight. Leave the default focus indicator or an equivalent accessible replacement.

For a neutral button use the neutral variant. Preserve a switch's semantic track state and its transient glass thumb. Keep the catalog's sizing and gesture logic together. Avoid stretching the knob separately or adding a colored line around the track. Check the active, inactive, keyboard-focus and mid-drag states separately.

The volume control uses the bar settings at depth 36. The play button and timeline use a subtle smoked tint `rgba(8,16,30,.165)` with white icons, refraction .9 and saturation 1.25. Use depth 20 and frost .5 for play, depth 16 and frost 1 for the timeline. The dark menu reduces lightIntensity to .32.
