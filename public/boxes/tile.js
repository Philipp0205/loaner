import { go } from "../state.js";
import { h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { crateSvg } from "./crate.js";

/** True when the dark palette should be used: the forced scheme, else the phone setting (dark is the default). */
export function isDark() {
  const forced = document.documentElement.getAttribute("data-ak-scheme");
  if (forced === "dark" || forced === "light") return forced === "dark";
  return !window.matchMedia("(prefers-color-scheme: light)").matches;
}

/** The crate front for a box as an element. The SVG text is built from escaped parts, so it is safe to insert. */
export function crateFront(box, count = box.count ?? (box.inserts || []).length) {
  const holder = h("span", { class: "crate", "data-crate": "" });
  holder.innerHTML = crateSvg({ color: box.color, dark: isDark(), name: box.name, count });
  return holder;
}

/** A crate front you can tap to open the box (#/box/:id). */
export function crateTile(box) {
  const count = box.count ?? (box.inserts || []).length;
  return h("button", { class: "crate-tile", type: "button", "data-box": box.id, "data-color": box.color, "aria-label": COPY.crateLabel(box.name, count), onclick: () => go(`#/box/${box.id}`) }, crateFront(box, count));
}
