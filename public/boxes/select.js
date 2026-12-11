import { api } from "../api.js";
import { moveBody } from "../offline/pure.js";
import { toastSaved } from "../offline/status.js";
import { h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { allBoxes } from "./pure.js";

/**
 * The Box select on my item page: None, or one of my boxes. A change saves at once (the insert takes the
 * box's shelf, or stays loose on its shelf). Returns null when I have no boxes yet.
 */
export async function itemBoxPicker(item, rerender) {
  const { shelves } = await api("GET", "/api/cellar");
  const boxes = allBoxes(shelves);
  if (!boxes.length) return null;
  const select = h("select", { id: "item-page-box", "data-item-box": "" },
    h("option", { value: "" }, COPY.noBox),
    boxes.map((b) => h("option", { value: b.id }, `${b.name} (${b.shelfName})`)));
  select.value = item.boxId || "";
  select.addEventListener("change", async () => {
    const result = await api("PUT", `/api/items/${item.id}/box`, moveBody(item, select.value || null));
    toastSaved(result, COPY.boxMoved);
    await rerender();
  });
  return h("label", { class: "field" }, h("span", null, COPY.boxSelect), select);
}
