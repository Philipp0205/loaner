# Box sizes

Each box can have a Eurobox format. Today every crate is drawn with one fixed shape.

## Sizes

Standard Euro containers come in footprints 600x400, 400x300 and 300x200 mm (plus 800x600 and 200x150, left out).
Common heights are about 120, 170, 220 and 320 mm. We offer the 12 combinations, ids as `LxWxH` in cm:

| footprint | heights |
|---|---|
| 60x40 | 60x40x12, 60x40x17, 60x40x22, 60x40x32 |
| 40x30 | 40x30x12, 40x30x17, 40x30x22, 40x30x32 |
| 30x20 | 30x20x12, 30x20x17, 30x20x22, 30x20x32 |

`60x40x22` is the default. It draws exactly like today, so existing boxes do not change.

## Data

- New nullable column `boxes.size TEXT`. Null means the default. Reading maps null to `60x40x22`.
- Migration in `src/boxes/schema.ts`: add the column only when `PRAGMA table_info(boxes)` lacks it. Safe on every start.
- API: `size` in the box view (always a string, the default when null). `POST /api/boxes` and `PATCH /api/boxes/:id` accept `size`; it must be one of the 12 ids, else 400. Absent on PATCH keeps the current size.
- One list of ids on the server (`src/boxes/sizes.ts`) and one in the client (`public/boxes/sizes.js`, with the cm numbers). A unit test keeps them equal.

## Drawing

Logic lives in `public/boxes/sizes.js`, no DOM.

Front view (`crate.js`): today's drawing is the picture of the default 60x40x22. Other sizes scale that picture by their real size relative to the default: width factor L/60, height factor H/22. So the default keeps today's SVG exactly, and taller or wider boxes look taller or wider in proportion.

- the crate picture spans about x 6 to 294 and y 8 to 204 today (288 wide, 196 tall)
- picture width = 288 * L/60, picture height = 196 * H/22
- the outer frame stays 300 wide for every size. Its height is 210 for every size except those whose picture is taller than 196 (height 32): then the frame grows by the extra picture height (210 + 196 * (32/22 - 1), about 299). Lid band, label overlay and rename field are placed from the top or by width, so they still line up; check the lid band and the label button sit on the crate for 32 cm boxes
- the picture is centered horizontally. On the box page the picture hangs from the top, so the rim stays under the lid band. On rack tiles and elsewhere the picture stands on the bottom line, so crates share one baseline
- parts (rim, ribs, handle, label) scale with the picture; scaling width and height by different factors is fine because the default itself is not to scale. Keep label text readable: scale the text with the width factor but not below a readable minimum
- a unit test checks the default output equals today's output

Rack tiles: crates of different sizes stand on one baseline. Give each tile svg the same frame and align tiles to the bottom of their grid row.

Top view (`topdown.js`): the frame gets the footprint ratio L : W through `aspect-ratio`, with `min-height` so the bins always fit; the frame grows when there are more inserts. Columns: 30x20 and smaller counts use fewer columns when the bins would get too narrow (reuse or extend `slotColumns`). Bins never overflow the frame.

The loose stuff box is virtual and keeps the default look.

## Picker

`sizePicker(selected, onPick, group)` in `public/boxes/form.js`, next to `colorPicker`: a fieldset of radio buttons, each a small front shape drawn in proportion (inline SVG or CSS box) with the size text like `60 × 40 × 22`. Grouped in three rows by footprint.

- New box form (`newBoxForm`): sends the chosen size.
- Box page owner actions (`actionsSection` in `screen.js`): shows the picker with the current size; a change sends PATCH and redraws, like the color picker.

Strings go in `public/boxes/copy.js`.

## Release

- What's new entry at the top of `changelog.js`; update the pin in `test/dark-mode.test.ts`.
- sw version v60 in `public/sw.js`, `test/sw-shape.test.ts`, `test/whats-new.test.ts`, `test/ui/native-feel.spec.ts`. Add `/boxes/sizes.js` to the precache list and to the list in `test/whats-new.test.ts`.

## Tests

- migration: old db without the column gets it, existing rows read as the default, running twice is safe
- API: create with size, bad size 400, patch size, absent keeps it
- sizes.js: proportions, default equals today's drawing
- UI: create a box with a non default size, see front and top view, change the size on the box page, an existing box keeps the default lookFront view (`crate.js`): todays drawing is the picture of the default 60x40x22. Other sizes scale that picture by their real size relative to the default: width factor L/60, height factor H/22. So the default keeps todays SVG exactly, and taller or wider boxes look taller or wider in proportion.

- the crate picture spans about x 6 to 294 and y 8 to 204 today (288 wide, 196 tall)
- picture width = 288 * L/60, picture height = 196 * H/22
- the outer frame stays 300 wide for every size. Its height is 210 for every size except those whose picture is taller than 196 (height 32): then the frame grows by the extra picture height (210 + 196 * (32/22 - 1), about 299). Lid band, label overlay and rename field are placed from the top or by width, so they still line up; check the lid band and the label button sit on the crate for 32 cm boxes
- the picture is centered horizontally. On the box page the picture hangs from the top, so the rim stays under the lid band. On rack tiles and elsewhere the picture stands on the bottom line, so crates share one baseline
- parts (rim, ribs, handle, label) scale with the picture; scaling width and height by different factors is fine because the default itself is not to scale. Keep label text readable: scale the text with the width factor but not below a readable minimum
- a unit test checks the default output equals todays output

Rack tiles: crates of different sizes stand on one baseline. Give each tile svg the same frame and align tiles to the bottom of their grid row.

Top view (`topdown.js`): the frame gets the footprint ratio L : W through `aspect-ratio`, with `min-height` so the bins always fit; the frame grows when there are more inserts. Columns: 30x20 and smaller counts use fewer columns when the bins would get too narrow (reuse or extend `slotColumns`). Bins never overflow the frame.

The loose stuff box is virtual and keeps the default look.

## Picker

`sizePicker(selected, onPick, group)` in `public/boxes/form.js`, next to `colorPicker`: a fieldset of radio buttons, each a small front shape drawn in proportion (inline SVG or CSS box) with the size text like `60 × 40 × 22`. Grouped in three rows by footprint.

- New box form (`newBoxForm`): sends the chosen size.
- Box page owner actions (`actionsSection` in `screen.js`): shows the picker with the current size; a change sends PATCH and redraws, like the color picker.

Strings go in `public/boxes/copy.js`.

## Release

- What's new entry at the top of `changelog.js`; update the pin in `test/dark-mode.test.ts`.
- sw version v60 in `public/sw.js`, `test/sw-shape.test.ts`, `test/whats-new.test.ts`, `test/ui/native-feel.spec.ts`. Add `/boxes/sizes.js` to the precache list and to the list in `test/whats-new.test.ts`.

## Tests

- migration: old db without the column gets it, existing rows read as the default, running twice is safe
- API: create with size, bad size 400, patch size, absent keeps it
- sizes.js: proportions, default equals today's drawing
- UI: create a box with a non default size, see front and top view, change the size on the box page, an existing box keeps the default look
