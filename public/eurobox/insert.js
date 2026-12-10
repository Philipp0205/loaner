import { h } from "../util.js";
import { EUROBOX_COPY } from "./copy.js";

/**
 * A shelf: a wrapper that stands its children (insert tiles) on birch boards between two rack posts.
 * Pure CSS does the boards, so it works for any number of tiles. `layout` is "grid" (Browse) or "stack" (My items).
 */
export function shelf(children, layout = "grid") {
  return h("div", { class: `shelf shelf-${layout}`, "data-shelf": "", role: "group", "aria-label": EUROBOX_COPY.shelfLabel }, h("div", { class: layout === "grid" ? "grid" : "stack" }, children));
}

/**
 * The window part of an insert: a lighter rim on top, a handle notch, and the photo inside the bin.
 * `inner` is the photo (or "No photo" state) and any badge, `label` is the cream strip content.
 */
export function insertFront(inner, label) {
  return h("span", { class: "insert", "data-insert": "" },
    h("span", { class: "ins-rim", "data-insert-rim": "", "aria-hidden": "true" }, h("span", { class: "ins-notch" })),
    h("span", { class: "ins-bin", "data-insert-bin": "" }, inner),
    h("span", { class: "ins-label", "data-insert-label": "" }, label),
  );
}

/** A plain photo window with the crate rim, for the item page and the My items thumbnail. */
export function insertFrame(inner, extra = "") {
  return h("div", { class: `ins-frame ${extra}`.trim(), "data-insert-frame": "" }, inner);
}
