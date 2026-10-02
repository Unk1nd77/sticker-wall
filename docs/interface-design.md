# Main screen: wall first

The primary task is choosing an owned sticker and placing it on the canvas.
Profile statistics, total participants and total placements do not help with that
task, so they are not shown on the home screen. The existing header profile link
opens the inventory, where the owned-copy count remains available.

The quick picker is a full-width row following the canvas AND the case sidebar.
It no longer leaves an unused lower-right grid cell. The sidebar stretches beside
the canvas; extra space goes to the existing case preview, not a new filler card.
The desktop canvas uses the remaining screen height after the compact heading
and picker. Short screens scroll rather than clipping controls or sticker cards.

## Color roles

The neutral Slate and Indigo values follow [Radix Colors](https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale).
The upstream [palette values](https://github.com/radix-ui/colors/blob/main/src/dark.ts)
are used as semantic tokens in `public/theme.css`, without a runtime dependency.

- Slate 1/2/3: page, panels, controls.
- Slate 6/7: panel borders and interactive-control borders.
- Slate 11/12: secondary and primary text.
- Indigo 9/10/11: primary action, hover state, links and focus/selection.
- Green: actual connection status. Red: errors or destructive feedback.
- Existing rarity colors: gameplay rarity, not general decoration.

Remove ambient neon halos and colored decorative shadows. Keep the requested
full-headline gradient subtle. Button sizes and interaction semantics remain the
same. Illustrations keep their own colors; the chest artwork itself can still
contain purple illumination. The rarity-based win feedback remains meaningful.
