/** Logic for boxes that needs no DOM, so it can be unit tested. */
import { DEFAULT_SIZE, crateLayout, labelRect, mapPoint, topColumns } from "./sizes.js";

/** The seven Eurobox colors, in the order the picker shows them. */
export const BOX_COLORS = ["gray", "blue", "red", "green", "yellow", "black", "natural"];

/**
 * The one place that defines how each color looks on a crate front: body top, mid and low, rim (hi), edge line,
 * and the rib colors. `alpha` below 1 lets the background show through (natural is a milky translucent white).
 * Black is dark anthracite with light ribs. The label slot is cream in every color and is not part of this.
 */
export const PALETTES = {
  light: {
    gray: { hi: "#d3d6d9", top: "#c3c6c9", mid: "#adafb2", low: "#9b9ea1", edge: "#6f7276", rib: "#8b8e92", ribHi: "#c9cccf", alpha: 1 },
    blue: { hi: "#8fb4e0", top: "#6f9fd6", mid: "#4f86c6", low: "#3f70ad", edge: "#254a7a", rib: "#3a679f", ribHi: "#a9c6e8", alpha: 1 },
    red: { hi: "#e8928c", top: "#dd746d", mid: "#c9534b", low: "#b2433c", edge: "#7c2823", rib: "#a23a34", ribHi: "#efaaa5", alpha: 1 },
    green: { hi: "#86c79a", top: "#62b37c", mid: "#489d64", low: "#3b8653", edge: "#21593a", rib: "#337a4b", ribHi: "#a3d6b3", alpha: 1 },
    yellow: { hi: "#f6dc7c", top: "#f0cd55", mid: "#e3b934", low: "#cba228", edge: "#8a6d12", rib: "#b8921f", ribHi: "#f8e69a", alpha: 1 },
    black: { hi: "#4a4d52", top: "#3d4045", mid: "#2f3236", low: "#25272b", edge: "#0f1012", rib: "#6c7076", ribHi: "#8b9096", alpha: 1 },
    natural: { hi: "#f7f7f4", top: "#efefea", mid: "#e4e4de", low: "#d6d6cf", edge: "#9a9a92", rib: "#c7c7bf", ribHi: "#ffffff", alpha: 0.8 },
  },
  dark: {
    gray: { hi: "#8e9297", top: "#7f8388", mid: "#6c7075", low: "#5b5f64", edge: "#3b3e42", rib: "#52565b", ribHi: "#8a8e93", alpha: 1 },
    blue: { hi: "#4a6f9e", top: "#41648f", mid: "#365783", low: "#2c4a72", edge: "#16293f", rib: "#2a4a74", ribHi: "#6b92c4", alpha: 1 },
    red: { hi: "#a65a55", top: "#964d48", mid: "#823f3b", low: "#6e3532", edge: "#3f1816", rib: "#6a2e2b", ribHi: "#c4807b", alpha: 1 },
    green: { hi: "#4f8f66", top: "#468259", mid: "#3b7149", low: "#305f3d", edge: "#17351f", rib: "#2a5236", ribHi: "#78b48c", alpha: 1 },
    yellow: { hi: "#b9a04a", top: "#ab923f", mid: "#977f32", low: "#826c29", edge: "#4c3d0c", rib: "#6f5b1d", ribHi: "#d2bd6a", alpha: 1 },
    black: { hi: "#34373b", top: "#2b2e32", mid: "#222428", low: "#1a1c1f", edge: "#08090a", rib: "#5a5e64", ribHi: "#7a7f85", alpha: 1 },
    natural: { hi: "#8f918e", top: "#84867f", mid: "#777972", low: "#696b65", edge: "#3d3e3a", rib: "#5f615b", ribHi: "#a9aba5", alpha: 0.85 },
  },
};

/** The palette for a color name and the dark flag. An unknown color falls back to gray. */
export function palette(color, dark) {
  const set = dark ? PALETTES.dark : PALETTES.light;
  return set[color] || set.gray;
}

/** The first grapheme of typed text (a flag or a family counts as one), or "" for blank text. */
export function firstEmoji(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (typeof Intl === "undefined" || !Intl.Segmenter) return [...text][0];
  for (const part of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) return part.segment;
  return "";
}

/** Escapes text for use inside SVG text and attributes. Box names are user text. */
export function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** The name as it fits the label slot: long names are cut with an ellipsis (the full name stays in the aria label). */
export function labelText(name, max = 20) {
  const chars = Array.from(String(name));
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}\u2026` : chars.join("");
}

/** Font size for the label name, smaller for longer names. */
export function labelSize(name) {
  const n = Array.from(String(name)).length;
  return n > 15 ? 14 : n > 11 ? 17 : 20;
}

/** "1 insert", "6 inserts". The small line on a crate label. */
export function insertCount(n) {
  return n === 1 ? "1 insert" : `${n} inserts`;
}

/** Rounds to two decimals, so the CSS stays short. */
const round2 = (n) => Math.round(n * 100) / 100;

/** Where the label slot sits on the crate, as percentages of its width and height. For an overlay button. */
export function labelHitArea(size = DEFAULT_SIZE, anchor = "top") {
  const { frameWidth, frameHeight } = crateLayout(size, anchor);
  const rect = labelRect(size, anchor);
  return {
    left: round2((rect.x / frameWidth) * 100),
    top: round2((rect.y / frameHeight) * 100),
    width: round2((rect.width / frameWidth) * 100),
    height: round2((rect.height / frameHeight) * 100),
  };
}

/** The inline style that places an absolutely positioned element over the label slot. */
export function labelHitStyle(size = DEFAULT_SIZE, anchor = "top") {
  const { left, top, width, height } = labelHitArea(size, anchor);
  return `left: ${left}%; top: ${top}%; width: ${width}%; height: ${height}%`;
}

/** The rename field's place and font on the label, in svg units, as inline custom properties (see boxes.css). */
export function nameFieldStyle(size = DEFAULT_SIZE, anchor = "top") {
  const rect = labelRect(size, anchor);
  const layout = crateLayout(size, anchor);
  const at = mapPoint(layout, 150, 130);
  return `--name-x:${round2(rect.x + rect.width * 2 / 128)};--name-y:${at.y};--name-w:${round2(rect.width * 124 / 128)}`;
}

/** The box with this id among a cellar's shelves, or undefined. */
export function findBox(shelves, id) {
  return shelves.flatMap((shelf) => shelf.boxes || []).find((box) => box.id === id);
}

/** Every loose insert on every shelf, for the "Put an insert in" picker. */
export function looseInserts(shelves) {
  return shelves.flatMap((shelf) => shelf.inserts || []);
}

/** Every box of a cellar with its shelf name, for the Box select on an insert. */
export function allBoxes(shelves) {
  return shelves.flatMap((shelf) => (shelf.boxes || []).map((box) => ({ id: box.id, name: box.name, shelfId: shelf.id, shelfName: shelf.name })));
}

/**
 * The calls an item save needs for its box, in order. Taking an insert out first lets its shelf change after;
 * putting it in takes the box's shelf, so the shelf must not be sent then. Returns { box, sendShelf }:
 * `box` is "keep" or the id/null to PUT, `sendShelf` says whether the PATCH may carry shelfId.
 */
export function boxSavePlan(currentBoxId, chosenBoxId) {
  const chosen = chosenBoxId || null;
  const current = currentBoxId || null;
  if (chosen === current) return { box: "keep", sendShelf: chosen === null };
  return { box: chosen, sendShelf: chosen === null };
}

/** The group ids a lend choice sends: the switch and the ticked groups. */
export function boxLendFields(lendable, groupIds) {
  return { lendable: !!lendable, groupIds: [...groupIds] };
}

/** True when an insert sits in its slot now (not out on a loan). Inserts without a slot count as in. */
export function isIn(insert) {
  return !insert.slot || insert.slot.state !== "out";
}

/** How many inserts the viewer sees and how many of them are in the box. */
export function slotCounts(inserts) {
  return { total: inserts.length, inside: inserts.filter(isIn).length };
}

/** Which inserts a whole-box loan would take (those in) and which stay behind (those out), by name. */
export function loanPlan(inserts) {
  return {
    included: inserts.filter(isIn).map((insert) => insert.name),
    behind: inserts.filter((insert) => !isIn(insert)).map((insert) => insert.name),
  };
}

/**
 * One insert shaped for the top-down view: a lent insert becomes an "out" slot, so it shows Ask instead of Borrow.
 * The shelf API reports a lent insert as `status: "lent"` with `lent.to`.
 */
export function looseSlot(item) {
  const out = item.status === "lent" && item.lent;
  return out ? { ...item, slot: { state: "out", to: out.to } } : { ...item };
}

/**
 * The virtual "Loose stuff" box for some loose inserts, or null when there are none. It is a view-only grouping:
 * it has no id, is never stored and is never sent to the API. `name` comes from copy.js. `mine` says whether the
 * viewer owns the inserts (the Cellar) so the screen can show owner actions.
 */
export function looseBox(inserts, name, mine = false) {
  if (!inserts.length) return null;
  return { virtual: true, name, color: "gray", mine, count: inserts.length, inserts: inserts.map(looseSlot) };
}

/** The crates of a rack: the real boxes first, then the virtual loose box last (only if there are loose inserts). */
export function crateList(boxes, inserts, name, mine = false) {
  const loose = looseBox(inserts, name, mine);
  return loose ? [...boxes, loose] : [...boxes];
}

/** The columns of the top-down grid: 2 for up to 6 inserts, 3 for more; fewer on the small footprint (see sizes.js). */
export function slotColumns(count, size = DEFAULT_SIZE) {
  return topColumns(count, size);
}

/** True when at least one insert is out, the only time the All / In the box / Lent out filters are worth showing. */
export function showFilters(inserts) {
  return inserts.some((insert) => insert.slot?.state === "out");
}

/** What tapping an insert does: "gap" (owner, out), "hand" (in a real box, in), else "page" (loose box, or out for others). */
export function tapAction(box, insert) {
  const out = insert.slot?.state === "out";
  if (box.mine && out && insert.slot.requestId) return "gap";
  if (box.virtual || out) return "page";
  return "hand";
}

/** Whose buttons the thing-in-hand sheet shows: "owner" for my box or my insert, else "borrower". */
export function handRole(box, insert) {
  return box.mine || insert.mine === true ? "owner" : "borrower";
}

/** The first letter of an insert name, upper case, for the no-photo placeholder. "?" for an empty name. */
export function placeholderLetter(name) {
  const first = Array.from(String(name || "").trim())[0];
  return first ? first.toUpperCase() : "?";
}
