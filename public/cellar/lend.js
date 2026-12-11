import { state } from "../state.js";
import { h } from "../util.js";
import { CELLAR_COPY as COPY } from "./copy.js";
import { lendFields, startShelf } from "./pure.js";

/**
 * The item form's Cellar fields: a shelf select, the "Lend to my groups" switch (off for a new item) and the
 * group picker, which shows only while the switch is on. `values()` gives the fields for the save request.
 */
export function lendControls(existing, shelves) {
  const select = h("select", { id: "item-shelf" }, shelves.map((s) => h("option", { value: s.id }, s.name)));
  select.value = startShelf(shelves, existing);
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
    h("label", { class: "check toggle-row" }, lend, COPY.lendLabel),
    h("p", { class: "hint" }, COPY.lendHint),
    groups,
  );
  return { node, values: () => ({ ...lendFields(lend.checked, chosen), shelfId: select.value || undefined }) };
}
