import { state } from "../state.js";
import { h } from "../util.js";
import { BOXES_COPY } from "../boxes/copy.js";
import { allBoxes } from "../boxes/pure.js";
import { whereSelect } from "../boxes/add/where.js";
import { CELLAR_COPY as COPY } from "./copy.js";
import { lendFields, startShelf } from "./pure.js";

/**
 * The item form's Cellar fields: a shelf select, the "Lend to my groups" switch (off for a new item) and the
 * group picker, which shows only while the switch is on. `values()` gives the fields for the save request.
 */
export function lendControls(existing, shelves, start = {}) {
  const select = h("select", { id: "item-shelf" }, shelves.map((s) => h("option", { value: s.id }, s.name)));
  select.value = startShelf(shelves, existing);
  const boxes = allBoxes(shelves);
  const box = h("select", { id: "item-box" }, h("option", { value: "" }, BOXES_COPY.noBox), boxes.map((b) => h("option", { value: b.id }, `${b.name} (${b.shelfName})`)));
  box.value = existing ? existing.boxId || "" : start.boxId || "";
  const where = whereSelect({ insertId: existing ? existing.insertId : start.insertId, selfId: existing ? existing.id : null, holdsItems: !!(existing && existing.contents && existing.contents.length) });
  const listeners = [];
  // An insert in a box sits on the box's shelf, so the shelf follows the box and cannot be picked alone.
  const syncBox = () => {
    const chosen = boxes.find((b) => b.id === box.value);
    if (chosen) select.value = chosen.shelfId;
    select.disabled = !!chosen;
  };
  box.addEventListener("change", () => {
    syncBox();
    where.load(box.value, false).catch(() => {});
    listeners.forEach((fn) => fn(box.value));
  });
  syncBox();
  where.load(box.value, true).catch(() => {});

  const lend = h("input", { type: "checkbox", id: "item-lendable", checked: !!(existing && existing.lendable) });
  const chosen = new Set(existing ? existing.groupIds : state.groupId ? [state.groupId] : []);
  const picks = state.groups.map((g) => h("label", { class: "check" },
    h("input", { type: "checkbox", value: g.id, "data-group": g.id, checked: chosen.has(g.id), onchange: (event) => (event.target.checked ? chosen.add(g.id) : chosen.delete(g.id)) }), g.name));
  const groups = h("fieldset", { "data-groups": "" }, h("legend", null, COPY.groupsLegend), picks.length ? picks : h("p", { class: "hint" }, COPY.noGroups));
  const sync = () => groups.classList.toggle("hidden", !lend.checked);
  lend.addEventListener("change", sync);
  sync();
  const node = h("div", { class: "stack" },
    h("label", { class: "field" }, h("span", null, COPY.shelfSelect), select),
    h("label", { class: "field" }, h("span", null, BOXES_COPY.boxSelect), box),
    where.node,
    h("label", { class: "check toggle-row" }, lend, COPY.lendLabel),
    h("p", { class: "hint" }, COPY.lendHint),
    groups,
  );
  return {
    node,
    values: () => ({ ...lendFields(lend.checked, chosen), shelfId: select.value || undefined, boxId: box.value || null, insertId: box.value ? where.value() || null : null }),
    boxId: () => box.value,
    onBox: (fn) => listeners.push(fn),
  };
}
