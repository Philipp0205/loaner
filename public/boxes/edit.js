import { api } from "../api.js";
import { afterClose } from "../labels/sheet.js";
import { busy, h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { colorPicker, emojiField, groupLend, sizePicker, transparentToggle } from "./form.js";
import { openPanel } from "./panel.js";

/** The shelf dropdown, set to the box's own shelf. */
function shelfField(box, shelves) {
  const select = h("select", { id: "box-shelf", "data-box-shelf": "" }, shelves.map((s) => h("option", { value: s.id }, s.name)));
  select.value = box.shelfId;
  return { node: h("label", { class: "field" }, h("span", null, COPY.shelfLabel), select), value: () => select.value };
}

/** The form with every box setting. One Save sends them all in a single PATCH. */
function editForm(box, shelves, onSaved) {
  const colors = colorPicker(box.color, () => {}, "box-page-color");
  const sizes = sizePicker(box.size, () => {}, "box-page-size");
  const clear = transparentToggle(box.transparent, () => {}, "box-page-transparent");
  const emoji = emojiField(box.emoji, () => {}, "box-page-emoji");
  const shelf = shelfField(box, shelves);
  const lend = groupLend(box, "box-page");
  const error = h("p", { class: "error-text", role: "alert" });
  const save = h("button", { class: "primary block", type: "submit", "data-save-box": "" }, COPY.save);
  const form = h("form", { class: "stack", "data-box-edit": "" }, colors.node, sizes.node, clear.node, emoji.node, shelf.node, lend.node, error, save);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(save, async () => {
      try {
        const body = { color: colors.value(), size: sizes.value(), transparent: clear.value(), emoji: emoji.value() || null, shelfId: shelf.value(), ...lend.values() };
        await api("PATCH", `/api/boxes/${box.id}`, body);
        toast(COPY.boxUpdated);
        onSaved();
      } catch (e) {
        error.textContent = e.message;
      }
    });
  });
  return form;
}

/** The Edit box sheet. After a save it closes and the box page draws again. */
export function openEditSheet(box, shelves, rerender) {
  let control = null;
  const form = editForm(box, shelves, () => afterClose(control, rerender));
  control = openPanel(COPY.editTitle(box.name), form);
}
