import { api } from "../../api.js";
import { h } from "../../util.js";
import { BOXES_COPY as COPY } from "../copy.js";
import { insertOptions, keepInsert } from "./pure.js";

/**
 * The "Where in the box" select. It shows only while a box is chosen. `load(boxId)` fetches that box's
 * top-level items and rebuilds the options (`keep` keeps the wanted insert, else it resets to loose);
 * `value()` is the chosen insert id or "" for loose in the box.
 */
export function whereSelect({ insertId = "", selfId = null, holdsItems = false } = {}) {
  const select = h("select", { id: "item-insert", "data-where": "" }, h("option", { value: "" }, COPY.looseInBox));
  const node = h("label", { class: "field hidden", "data-where-field": "" }, h("span", null, COPY.whereLabel), select);
  let wanted = insertId || "";
  let serial = 0;
  /** Loads the options for a box, or hides the select when there is no box. A late reply for an old box is ignored. */
  async function load(boxId, keep = false) {
    const mine = ++serial;
    if (!keep) wanted = "";
    node.classList.toggle("hidden", !boxId);
    if (!boxId) {
      select.replaceChildren(h("option", { value: "" }, COPY.looseInBox));
      return;
    }
    const { box } = await api("GET", `/api/boxes/${boxId}`);
    if (mine !== serial) return;
    const options = insertOptions(box.inserts, { selfId, holdsItems });
    select.replaceChildren(h("option", { value: "" }, COPY.looseInBox), ...options.map((o) => h("option", { value: o.value }, o.label)));
    select.value = keepInsert(options, wanted);
  }
  select.addEventListener("change", () => { wanted = select.value; });
  return { node, load, value: () => select.value };
}
