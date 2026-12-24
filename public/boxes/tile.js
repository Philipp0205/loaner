import { go } from "../state.js";
import { h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { crateSvg } from "./crate.js";
import { exampleTag } from "./example.js";
import { startPull } from "./pull.js";
import { DEFAULT_SIZE } from "./sizes.js";

/** True when the dark palette should be used: the forced scheme, else the phone setting (dark is the default). */
export function isDark() {
  const forced = document.documentElement.getAttribute("data-ak-scheme");
  if (forced === "dark" || forced === "light") return forced === "dark";
  return !window.matchMedia("(prefers-color-scheme: light)").matches;
}

/**
 * The crate front for a box as an element. The SVG text is built from escaped parts, so it is safe to insert.
 * `anchor` "top" hangs the picture from the rim (box page), "bottom" stands it on the baseline (racks).
 */
export function crateFront(box, count = box.count ?? (box.inserts || []).length, anchor = "top") {
  const holder = h("span", { class: `crate${box.transparent ? " clear" : ""}`, "data-crate": "", "data-size": box.size || DEFAULT_SIZE, ...(box.transparent ? { "data-transparent": "" } : {}) });
  holder.innerHTML = crateSvg({ color: box.color, dark: isDark(), name: box.name, count, size: box.size, anchor, transparent: !!box.transparent });
  return holder;
}

/**
 * The crate front for the virtual "Loose stuff" box. Looks like any crate (same renderer, gray) but opens `href`
 * and carries data-virtual-box instead of a box id, because it is not a real box.
 */
export function virtualCrateTile(box, href) {
  return h("button", { class: "crate-tile", type: "button", "data-virtual-box": "", "data-color": box.color, "aria-label": COPY.crateLabel(box.name, box.count), onclick: () => go(href) }, crateFront(box, box.count, "bottom"));
}

/** One crate of a rack: a real box opens #/box/:id, the virtual one opens `looseHref`. */
export function rackCrate(box, looseHref) {
  return box.virtual ? virtualCrateTile(box, looseHref) : crateTile(box);
}

/** A crate front you can tap to open the box (#/box/:id). */
export function crateTile(box) {
  const count = box.count ?? (box.inserts || []).length;
  return h("button", { class: "crate-tile", type: "button", "data-box": box.id, "data-color": box.color, "aria-label": COPY.crateLabel(box.name, count), onclick: (event) => { startPull(event.currentTarget, box.id); go(`#/box/${box.id}`); } }, crateFront(box, count, "bottom"), exampleTag(box));
}
