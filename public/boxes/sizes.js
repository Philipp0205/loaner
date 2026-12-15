// Eurobox sizes for the client: the 12 ids with their cm numbers and the proportions the drawings use. No DOM.

/** Footprint (length x width, cm) and the four common heights. Same list as src/boxes/sizes.ts, a test keeps them equal. */
const FOOTPRINTS = [{ length: 60, width: 40 }, { length: 40, width: 30 }, { length: 30, width: 20 }];
const HEIGHTS = [12, 17, 22, 32];

/** The 12 sizes in order: { id: "60x40x22", length, width, height }. */
export const BOX_SIZES = FOOTPRINTS.flatMap((f) => HEIGHTS.map((height) => ({ id: `${f.length}x${f.width}x${height}`, length: f.length, width: f.width, height })));

/** The default size. It draws exactly like the original crate. */
export const DEFAULT_SIZE = "60x40x22";

/** The picture of the default crate in svg units: x 6 to 294, y 8 to 204 inside the 300 x 210 frame. */
export const PICTURE = { width: 288, height: 196, top: 8, bottomGap: 6, frame: { width: 300, height: 210 } };

/** The size record for an id. Null, undefined or an unknown id gives the default. */
export function sizeInfo(id) {
  return BOX_SIZES.find((s) => s.id === id) || BOX_SIZES.find((s) => s.id === DEFAULT_SIZE);
}

/** The text on a picker button, "60 × 40 × 22". */
export function sizeText(id) {
  const s = sizeInfo(id);
  return `${s.length} \u00d7 ${s.width} \u00d7 ${s.height}`;
}

/** The sizes grouped by footprint, for the picker rows: [{ key: "60x40", sizes: [...] }, ...]. */
export function sizeRows() {
  return FOOTPRINTS.map((f) => ({ key: `${f.length}x${f.width}`, sizes: BOX_SIZES.filter((s) => s.length === f.length) }));
}

/** The length keys in order: ["60x40", "40x30", "30x20"]. */
export function sizeLengths() {
  return FOOTPRINTS.map((f) => `${f.length}x${f.width}`);
}

/** The four sizes that share a length key like "60x40". Empty for an unknown key. */
export function sizesOfLength(key) {
  return BOX_SIZES.filter((s) => `${s.length}x${s.width}` === key);
}

/** The length key of a size id: "60x40x22" gives "60x40". Unknown ids give the default's key. */
export function lengthOfSize(id) {
  const s = sizeInfo(id);
  return `${s.length}x${s.width}`;
}

/** Width and height factors against the default 60x40x22. */
export function sizeScale(id) {
  const s = sizeInfo(id);
  return { sx: s.length / 60, sy: s.height / 22 };
}

/** Rounds to two decimals so the markup stays short and a default maps to itself. */
const r2 = (n) => Math.round(n * 100) / 100;

/**
 * How the front view draws a size inside its frame. The frame is 300 wide. `anchor` "top" hangs the picture from the
 * rim line and the frame ends 6 below the picture (box page, so short crates leave no gap). "bottom" stands it on
 * the bottom line of a common frame, 210 tall and taller only for 32 cm (racks, shared baseline). `transform` maps default picture coordinates to the frame,
 * or is "" for the default size so its svg stays as it always was.
 */
export function crateLayout(id, anchor = "top") {
  const { sx, sy } = sizeScale(id);
  const pictureHeight = PICTURE.height * sy;
  const common = r2(PICTURE.frame.height + Math.max(0, pictureHeight - PICTURE.height));
  const frameHeight = anchor === "bottom" ? common : r2(PICTURE.top + pictureHeight + PICTURE.bottomGap);
  const top = anchor === "bottom" ? frameHeight - PICTURE.bottomGap - pictureHeight : PICTURE.top;
  const isDefault = sx === 1 && sy === 1;
  const move = `translate(${r2(150 * (1 - sx))} ${r2(top - PICTURE.top * sy)}) scale(${r2(sx)} ${r2(sy)})`;
  return { sx, sy, top, frameWidth: PICTURE.frame.width, frameHeight, isDefault, transform: isDefault ? "" : move };
}

/** Maps a point of the default picture to the frame for this layout. */
export function mapPoint(layout, x, y) {
  return { x: r2(150 + (x - 150) * layout.sx), y: r2(layout.top + (y - PICTURE.top) * layout.sy) };
}

/** The cream label slot of the default picture, in svg units. */
const LABEL = { x: 86, y: 98, width: 128, height: 74 };

/** Where the label slot sits in the frame for a size: { x, y, width, height } in svg units. */
export function labelRect(id, anchor = "top") {
  const layout = crateLayout(id, anchor);
  const at = mapPoint(layout, LABEL.x, LABEL.y);
  return { x: at.x, y: at.y, width: r2(LABEL.width * layout.sx), height: r2(LABEL.height * layout.sy) };
}

/** Text sizes shrink with the width factor but stay readable: never below `min` svg units. */
export function textSize(base, sx, min) {
  return Math.round(Math.max(base * sx, min) * 10) / 10;
}

/** The longest label name that fits the slot: 20 characters on the default, fewer on narrower crates (at least 8). */
export function nameChars(sx) {
  return Math.max(8, Math.floor(20 * sx));
}

/** The footprint ratio as a CSS aspect-ratio value, "60 / 40". */
export function footprintRatio(id) {
  const s = sizeInfo(id);
  return `${s.length} / ${s.width}`;
}

/**
 * Columns of the top view grid: 2 for up to 6 inserts, 3 for more (the default). The small 30x20 footprint never
 * goes past 2 and gives a single bin the whole width, so bins do not get too narrow.
 */
export function topColumns(count, id = DEFAULT_SIZE) {
  const base = count > 6 ? 3 : 2;
  if (sizeInfo(id).length !== 30) return base;
  return count <= 1 ? 1 : Math.min(base, 2);
}

/** The picker shape of a size: its front in px, 1.1 px per cm. */
export function shapePx(id) {
  const s = sizeInfo(id);
  return { width: Math.round(s.length * 1.1), height: Math.round(s.height * 1.1) };
}

/** The footprint depth over length, as a number ("40 / 60" gives 0.6667): the top view's minimum height per width. */
export function footprintDepth(id) {
  const s = sizeInfo(id);
  return Math.round((s.width / s.length) * 10000) / 10000;
}

/**
 * The lid band over the rim of a sized crate, in svg units of the 300 wide frame: { left, top, width, height }.
 * Null for the default size, which keeps the percentages of the stylesheet.
 */
export function lidBand(id) {
  const layout = crateLayout(id, "top");
  if (layout.isDefault) return null;
  return { left: r2(150 - (PICTURE.width / 2) * layout.sx), top: layout.top, width: r2(PICTURE.width * layout.sx), height: r2(26 * layout.sy) };
}
