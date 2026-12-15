import { api } from "../api.js";
import { state } from "../state.js";
import { busy, h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { BOX_COLORS, boxLendFields, palette } from "./pure.js";
import { DEFAULT_SIZE, shapePx, sizeInfo, sizeRows, sizeText } from "./sizes.js";

/**
 * Seven swatches as radio buttons, one per Eurobox color. Each carries its color name as an accessible label.
 * `onPick(color)` runs on a change. `value()` gives the chosen color.
 */
export function colorPicker(selected, onPick = () => {}, group = "box-color") {
  let chosen = selected;
  const swatches = BOX_COLORS.map((color) => {
    const p = palette(color, false);
    const input = h("input", { type: "radio", name: group, value: color, "aria-label": COPY.colorName[color], "data-color-swatch": color, checked: color === selected });
    input.addEventListener("change", () => {
      chosen = color;
      onPick(color);
    });
    return h("label", { class: "swatch", title: COPY.colorName[color] }, input, h("span", { class: "swatch-dot", "aria-hidden": "true", style: `background: linear-gradient(180deg, ${p.top}, ${p.low}); border-color: ${p.edge}` }));
  });
  const node = h("fieldset", { class: "color-picker", "data-color-picker": "" }, h("legend", null, COPY.colorLegend), h("div", { class: "swatches" }, swatches));
  return { node, value: () => chosen };
}

/** One size option: a radio with a small front shape in proportion (L wide, H tall) and the text "60 × 40 × 22". */
function sizeOption(s, selected, group, pick) {
  const input = h("input", { type: "radio", name: group, value: s.id, "data-size-option": s.id, checked: s.id === selected });
  input.addEventListener("change", () => pick(s.id));
  const { width, height } = shapePx(s.id);
  const shape = h("span", { class: "size-shape", "aria-hidden": "true", style: `width:${width}px;height:${height}px` });
  return h("label", { class: "size-opt", title: sizeText(s.id) }, input, shape, h("span", { class: "size-text" }, sizeText(s.id)));
}

/**
 * The 12 Eurobox sizes as radio buttons in three rows, one per footprint. `onPick(id)` runs on a change.
 * `value()` gives the chosen size id.
 */
export function sizePicker(selected, onPick = () => {}, group = "box-size") {
  let chosen = sizeInfo(selected).id;
  const pick = (id) => {
    chosen = id;
    onPick(id);
  };
  const rows = sizeRows().map((row) => h("div", { class: "size-row", role: "group", "aria-label": COPY.sizeRow(row.key), "data-size-row": row.key }, row.sizes.map((s) => sizeOption(s, chosen, group, pick))));
  const node = h("fieldset", { class: "size-picker", "data-size-picker": "" }, h("legend", null, COPY.sizeLegend), rows);
  return { node, value: () => chosen };
}

/** The Transparent box switch. `onPick(bool)` runs on a change, `value()` gives the state. */
export function transparentToggle(selected, onPick = () => {}, id = "box-transparent") {
  const input = h("input", { type: "checkbox", id, "data-transparent-toggle": "", checked: !!selected });
  input.addEventListener("change", () => onPick(input.checked));
  const node = h("div", { class: "stack toggle-box" }, h("label", { class: "check toggle-row" }, input, COPY.transparentLabel), h("p", { class: "hint" }, COPY.transparentHint));
  return { node, value: () => input.checked };
}

/**
 * The "Lend to my groups" switch with the group picker, which shows only while the switch is on.
 * `values()` gives { lendable, groupIds } for a save request.
 */
export function groupLend(existing, idPrefix = "box") {
  const lend = h("input", { type: "checkbox", id: `${idPrefix}-lendable`, checked: !!(existing && existing.lendable) });
  const chosen = new Set(existing ? existing.groupIds : state.groupId ? [state.groupId] : []);
  const picks = state.groups.map((g) => h("label", { class: "check" },
    h("input", { type: "checkbox", value: g.id, "data-group": g.id, checked: chosen.has(g.id), onchange: (event) => (event.target.checked ? chosen.add(g.id) : chosen.delete(g.id)) }), g.name));
  const groups = h("fieldset", { "data-groups": "" }, h("legend", null, COPY.groupsLegend), picks.length ? picks : h("p", { class: "hint" }, COPY.noGroups));
  const sync = () => groups.classList.toggle("hidden", !lend.checked);
  lend.addEventListener("change", sync);
  sync();
  const node = h("div", { class: "stack" }, h("label", { class: "check toggle-row" }, lend, COPY.lendLabel), h("p", { class: "hint" }, COPY.lendHint), groups);
  return { node, values: () => boxLendFields(lend.checked, chosen) };
}

/** The "New box" form for one shelf: name, color, and the lend switch. `onDone(box)` runs after the box is made. */
export function newBoxForm(shelf, onDone, onCancel) {
  const name = h("input", { type: "text", maxlength: "40", required: true, "aria-label": COPY.boxNameLabel, "data-box-name": "" });
  const colors = colorPicker("gray", () => {}, `new-box-${shelf.id}`);
  const sizes = sizePicker(DEFAULT_SIZE, () => {}, `new-box-size-${shelf.id}`);
  const lend = groupLend(null, `new-box-${shelf.id}`);
  const clear = transparentToggle(false, () => {}, `new-box-clear-${shelf.id}`);
  const error = h("p", { class: "error-text", role: "alert" });
  const submit = h("button", { class: "primary", type: "submit" }, COPY.createBox);
  const form = h("form", { class: "stack box-form", "data-box-form": "" },
    h("label", { class: "field" }, h("span", null, COPY.boxNameLabel), name), colors.node, sizes.node, clear.node, lend.node, error,
    h("div", { class: "shelf-actions" }, submit, h("button", { type: "button", onclick: onCancel }, COPY.cancel)));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(submit, async () => {
      try {
        const { box } = await api("POST", "/api/boxes", { name: name.value, shelfId: shelf.id, color: colors.value(), size: sizes.value(), transparent: clear.value(), ...lend.values() });
        await onDone(box);
      } catch (e) {
        error.textContent = e.message;
      }
    });
  });
  return form;
}

