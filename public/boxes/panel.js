import { showSheet } from "../overlay.js";
import { h } from "../util.js";

/** A plain sheet with a grabber, a title and a scrolling body. Returns the sheet control ({ close }) or null. */
export function openPanel(title, body, extra = {}) {
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }), h("h2", { id: "box-panel-title" }, title));
  const sheet = h("div", { class: "ak-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "box-panel-title", ...extra }, head, h("div", { class: "ak-sheet-scroll" }, body));
  return showSheet(sheet, { head });
}
