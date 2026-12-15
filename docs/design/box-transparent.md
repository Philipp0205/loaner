# Transparent boxes

A box can be marked transparent: a clear plastic Eurobox. Opaque boxes look exactly as before.

## Data

- New nullable column `boxes.transparent INTEGER`. Null and 0 mean opaque, 1 means transparent.
- Migration in `src/boxes/schema.ts`: add the column only when `PRAGMA table_info(boxes)` lacks it. Safe on every start.
- API: the box view returns `transparent` as a boolean (null reads as false). `POST /api/boxes` and `PATCH /api/boxes/:id` accept `transparent`; it must be a boolean, else 400. Absent on PATCH keeps the value.
- The loose stuff box is virtual and stays opaque.

## Drawing

- Front (`crate.js`, `crateSvg({ transparent })`): the shell is drawn with low group opacity (0.34 light, 0.4 dark), and faint bin shapes (one per insert, at most four) are drawn behind it, so they show through the front. The label slot art stays opaque cream, so the name and count stay readable. The base line is half transparent.
- Rack tiles and the box page use the same `crateFront`, which adds `data-transparent` and the class `clear` on the crate.
- Top view (`topdown.js`): the frame gets the class `clear`; its background is a faint tint and the edge is softer. The bins keep their normal look.

## UI

`transparentToggle(selected, onPick, id)` in `public/boxes/form.js`: a checkbox row with a hint, placed after the size picker in the New box form and in the owner actions on the box page (a change sends PATCH and redraws). Strings are in `public/boxes/copy.js`.

## Tap to open

A tap anywhere on the closed crate front opens the lid (owner only), through the same `openLid` flow as the lid button. The label button and the rename field do not open it. The lid button stays the keyboard and screen reader control; the front has no extra button.
