import { api } from "../api.js";
import { LABELS_COPY } from "../labels/copy.js";
import { afterClose, openLabelSheet } from "../labels/sheet.js";
import { showSheet } from "../overlay.js";
import { h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { renameForm } from "./form.js";
import { labelHitStyle } from "./pure.js";

/**
 * The rename dialog of an owned box: the rename form, then the QR label button below it. Saving renames the
 * box, closes the sheet and redraws the page. QR label closes this sheet first and opens the label sheet after.
 */
export function openRenameSheet(box, rerender) {
  let control = null;
  const save = async (name) => {
    await api("PATCH", `/api/boxes/${box.id}`, { name });
    toast(COPY.renamed);
    afterClose(control, rerender);
  };
  const form = renameForm(box.name, save, () => control?.close());
  const qr = h("button", { type: "button", "data-box-label": "", onclick: () => afterClose(control, () => openLabelSheet(box)) }, LABELS_COPY.qrLabel);
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }), h("h2", { id: "rename-sheet-title" }, COPY.renameSheetTitle));
  const body = h("div", { class: "ak-sheet-scroll rename-sheet" }, form, qr);
  const sheet = h("div", { class: "ak-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "rename-sheet-title", "data-rename-sheet": "" }, head, body);
  control = showSheet(sheet, { head });
}

/** The invisible button laid over the crate's label slot. Owners only. */
export function titleButton(box, rerender) {
  return h("button", { class: "title-edit", type: "button", "data-box-title-edit": "", style: labelHitStyle(), "aria-label": COPY.titleEdit(box.name), onclick: () => openRenameSheet(box, rerender) });
}
