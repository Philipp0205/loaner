import { api } from "../api.js";
import { LABELS_COPY } from "../labels/copy.js";
import { openLabelSheet } from "../labels/sheet.js";
import { h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { labelHitStyle, labelSize, nameFieldStyle } from "./pure.js";
import { sizeScale, textSize } from "./sizes.js";

/** The owner's QR label button. It used to live in the rename dialog. */
export function qrButton(box) {
  return h("button", { type: "button", "data-box-label": "", onclick: () => openLabelSheet(box) }, LABELS_COPY.qrLabel);
}

/**
 * The label slot of an owned box, placed inside the crate front. It is an invisible button; a tap hides the drawn name
 * and puts a bare text field on that line, in the same font and size, so the name on the label itself becomes editable.
 * Enter or leaving the field saves, Escape puts the old name back. An empty, unchanged or rejected name changes nothing.
 */
export function titleButton(box, rerender) {
  const button = h("button", { class: "title-edit", type: "button", "data-box-title-edit": "", style: labelHitStyle(box.size), "aria-label": COPY.titleEdit(box.name) });
  button.onclick = () => {
    const crate = button.parentElement;
    const input = h("input", { class: "title-input", type: "text", maxlength: "40", "data-box-name": "", "aria-label": COPY.boxNameLabel, enterkeyhint: "done", autocomplete: "off", spellcheck: "false", value: box.name, style: nameFieldStyle(box.size) });
    // The drawn name shrinks for longer names, so the field follows as the name is typed.
    const fit = () => input.style.setProperty("--name-size", String(textSize(labelSize(input.value), sizeScale(box.size).sx, 11)));
    fit();
    input.addEventListener("input", fit);
    let done = false;
    const close = () => {
      crate?.classList.remove("renaming");
      input.replaceWith(button);
    };
    const finish = async (save) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (!save || !name || name === box.name) return close();
      try {
        await api("PATCH", `/api/boxes/${box.id}`, { name });
        toast(COPY.renamed);
        await rerender();
      } catch (e) {
        toast(e.message);
        close();
      }
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); finish(true); }
      else if (event.key === "Escape") { event.preventDefault(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    crate?.classList.add("renaming");
    button.replaceWith(input);
    input.focus();
    input.select();
  };
  return button;
}
