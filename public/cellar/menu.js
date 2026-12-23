import { showSheet } from "../overlay.js";
import { afterClose } from "../labels/sheet.js";
import { h } from "../util.js";

/** Runs `fn` once the closed sheet has slid out and the app behind it is back to full size (so layout reads are true). */
function afterSlideOut(fn) {
  const until = Date.now() + 1000;
  const check = () => {
    if (!document.querySelector(".ak-sheet-behind") || Date.now() > until) fn();
    else requestAnimationFrame(check);
  };
  check();
}

/**
 * A small action sheet: a title and one button per row. Rows are { label, key, danger, run }.
 * Picking a row closes the sheet, then runs `run` once the sheet is gone.
 */
export function openMenu(title, rows) {
  let control = null;
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }), h("h2", { id: "cellar-menu-title" }, title));
  const buttons = rows.map((row) => h("button", { type: "button", class: `needs-row${row.danger ? " danger" : ""}`, "data-menu": row.key, onclick: () => afterClose(control, () => afterSlideOut(row.run)) },
    h("span", { class: "needs-row-name" }, row.label)));
  const sheet = h("div", { class: "ak-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "cellar-menu-title" },
    head, h("div", { class: "ak-sheet-scroll" }, buttons));
  control = showSheet(sheet, { head });
  return control;
}
