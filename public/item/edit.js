import { go } from "../state.js";
import { itemBoxPicker } from "../boxes/select.js";
import { h } from "../util.js";
import { ITEM_COPY as COPY } from "./copy.js";

/**
 * The owner's Edit panel, hidden until Edit is tapped: the Box dropdown (saves on change), Edit details and Done.
 * Done closes it by redrawing the page read-only.
 */
export async function editPanel(item, rerender) {
  const picker = await itemBoxPicker(item, async () => {});
  return h("section", { class: "stack", id: "item-edit", "data-item-edit": "", hidden: true },
    picker,
    h("button", { class: "block", type: "button", "data-edit-details": "", onclick: () => go(`#/mine/edit/${item.id}`) }, COPY.editDetails),
    h("button", { class: "primary block", type: "button", "data-edit-done": "", onclick: rerender }, COPY.done));
}

/** The Edit button for the sticky bar. It opens the panel and scrolls it into view. */
export function editButton(panel) {
  return h("button", {
    class: "primary", type: "button", "data-edit-item": "",
    onclick: () => { panel.hidden = false; panel.scrollIntoView?.({ block: "center" }); },
  }, COPY.edit);
}
