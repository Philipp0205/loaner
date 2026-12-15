# Size picker: length first

Today the size picker shows all 12 Eurobox sizes at once, in three rows by footprint (`docs/design/box-sizes.md`). On a phone each row wraps, so the fourth height of a footprint sits alone on the next line and the picker takes about half the screen.

The ask: pick a length first, then see all boxes with that length. Each footprint has its own length (60, 40, 30 cm), so a length is the same as a footprint.

## References

The Mobbin MCP connector refused every search with "Mobbin MCP requires a paid plan", so these come from Mobbin's public screen pages, found by web search and opened directly.

| pattern | reference | what it shows |
|---|---|---|
| segmented control, then a size grid | [Nike SNKRS size selector](https://mobbin.com/explore/screens/cca2b1dd-e759-4eb7-9cee-70e8b2eece07) | Men's / Women's as two halves of one bar; the grid below shows only that group's sizes, the chosen size filled |
| horizontal size strip, then the offers for that size | [GOAT size selection](https://mobbin.com/explore/screens/aa06354b-2da6-457a-8311-570c6a0187ad) | sizes in a scrolling strip with an underline on the chosen one, results below |
| all groups stacked, with headings | [On filter options](https://mobbin.com/explore/screens/250d1491-3fc3-4029-9b3d-1328a62bbd86) | women's and men's sizes as separate grids, all visible (close to today's picker) |
| one axis of cards, the other axis filtered by it | [Amazon product options](https://mobbin.com/explore/screens/00fdbda8-faf9-499e-b151-1833d09d73bd) | color cards with pictures on top; the size cards below list only sizes for that color |
| chips that filter a result grid | [Shop product listing](https://mobbin.com/explore/screens/13916927-d760-486a-8586-b19777d44492), [Amazon filter categories](https://mobbin.com/explore/screens/76b594cd-b907-4efb-a896-94cd8b7eaf23) | pill chips, the active one filled; results update below |
| tabs, then a plain list | [On size selected](https://mobbin.com/explore/screens/8f33c0c7-82ff-4d08-b5d0-145573ad47b9) | two tabs over a vertical list of sizes |

## Chosen pattern

Segmented control for the length, then one row of four height cards. It follows the Nike SNKRS selector, with the proportional front shapes we already draw (like Amazon's option cards with pictures).

- Under the legend "Size (cm)": a segmented control with three equal segments, "60 × 40", "40 × 30", "30 × 20". Real radio buttons, grouped, keyboard friendly. The active segment is filled like our checked chips.
- Below it: one row of four cards for the heights 12, 17, 22, 32 of that footprint. Same card as today: proportional front shape and the full text "60 × 40 × 22". Four cards fit one row at 390 px, and stay readable down to 320 px.
- The picker opens on the length of the current size (the default 60 × 40 for a new box; the box's own size on the box page).
- Switching the length only changes which four cards show. It does not change the size. If the current size has another length, none of the four cards is checked, and a small hint under the row says "Current: 60 × 40 × 22". Picking a card selects that size (on the box page it saves and redraws, as today).
- Switching back to the length of the current size shows it checked again.

Why this one:
- It matches the ask literally: length first, then all boxes of that length.
- Three fixed segments fit one line; no scrolling like a strip, and no hidden choices.
- It cuts the picker from about six lines of cards to two lines.
- Browsing lengths never changes a saved box by accident, which matters on the box page where every pick sends a PATCH.
- Plain HTML radios and CSS, no dependency. The data model, API and size ids stay the same.

## Not chosen

- Horizontal size strip (GOAT): more scrolling than three fixed choices need.
- Stacked groups (On filter): that is today's picker.
- Chips (Shop, Amazon filters): fine, but a segmented control shows the three lengths as one unit and reads as "choose one".
- Tabs over a list (On): a vertical list is taller than a row of cards and loses the shapes.
