import { api } from "../api.js";
import { LABELS_COPY } from "../labels/copy.js";
import { openLabelSheet } from "../labels/sheet.js";
import { h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { labelHitStyle } from "./pure.js";

/** The owner's QR label button. It used to live in the rename dialog. */
export function qrButton(box) {
  return h("button", { type: "button", "data-box-label": "", onclick: () => openLabelSheet(box) }, LABELS_COPY.qrLabel);
}

/**
 * The label slot of an owned box. It is an invisible button; a tap swaps it for a text field in the same spot, so
 * the name is edited right on the box. Enter or leaving the field saves, Escape puts the old name back. An empty,
 * unchanged or rejected name changes nothing.
 */
export function titleButton(box, rerender) {
  const button = h("button", { class: "title-edit", type: "button", "data-box-title-edit": "", style: labelHitStyle(), "aria-label": COPY.titleEdit(box.name) });
  button.onclick = () => {
    const input = h("input", { class: "title-edit title-input", type: "text", maxlength: "40", "data-box-name": "", style: labelHitStyle(), "aria-label": COPY.boxNameLabel, enterkeyhint: "done", value: box.name });
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (!save || !name || name === box.name) return input.replaceWith(button);
      try {
        await api("PATCH", `/api/boxes/${box.id}`, { name });
        toast(COPY.renamed);
        await rerender();
      } catch (e) {
        toast(e.message);
        input.replaceWith(button);
      }
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); finish(true); }
      else if (event.key === "Escape") { event.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    button.replaceWith(input);
    input.focus();
    input.select();
  };
  return button;
}
