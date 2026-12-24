import { api } from "../api.js";
import { openMenu } from "../cellar/menu.js";
import { icon } from "../icons.js";
import { LABELS_COPY } from "../labels/copy.js";
import { afterClose, openLabelSheet } from "../labels/sheet.js";
import { moveBody } from "../offline/pure.js";
import { toastSaved } from "../offline/status.js";
import { go } from "../state.js";
import { busy, h, toast } from "../util.js";
import { newInRoute } from "./add/pure.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { openEditSheet } from "./edit.js";
import { historyCard } from "./loan.js";
import { openPanel } from "./panel.js";
import { looseInserts } from "./pure.js";

/** The Put an insert in sheet: pick one of my loose inserts, from any shelf. It takes this box's shelf. */
function openPutIn(box, loose, rerender) {
  let control = null;
  const select = h("select", { id: "put-in-select", "aria-label": COPY.putInLabel },
    h("option", { value: "" }, COPY.putInChoose),
    loose.map((item) => h("option", { value: item.id }, item.name)));
  const add = h("button", { class: "primary", type: "button", "data-put-in": "", onclick: () => select.value && busy(add, async () => {
    const item = loose.find((entry) => entry.id === select.value);
    const result = await api("PUT", `/api/items/${select.value}/box`, moveBody(item, box.id, null));
    toastSaved(result, COPY.putInDone);
    afterClose(control, rerender);
  }) }, COPY.putIn);
  control = openPanel(COPY.putIn, h("div", { class: "shelf-form" }, select, add));
}

/** Asks first, then deletes the box and goes to the Cellar. */
async function deleteBox(box) {
  if (!confirm(box.example ? COPY.exampleDeleteConfirm(box.name) : COPY.deleteConfirm(box.name))) return;
  await api("DELETE", `/api/boxes/${box.id}`);
  toast(COPY.deleted);
  go("#/mine");
}

/** The rows of the "..." sheet. The owner gets every action; anyone else only sees the loan history. */
function menuRows(box, shelves, rerender) {
  const history = { key: "history", label: COPY.historyHeading, run: () => openPanel(COPY.historyHeading, historyCard(box)) };
  if (!box.mine) return [history];
  const loose = looseInserts(shelves);
  return [
    { key: "edit", label: COPY.editBox, run: () => openEditSheet(box, shelves, rerender) },
    { key: "add", label: COPY.addItem, run: () => go(newInRoute(box.id)) },
    loose.length ? { key: "put-in", label: COPY.putIn, run: () => openPutIn(box, loose, rerender) } : null,
    { key: "qr", label: LABELS_COPY.qrLabel, run: () => openLabelSheet(box) },
    history,
    { key: "delete", label: COPY.deleteBox, danger: true, run: () => deleteBox(box) },
  ].filter(Boolean);
}

/** The "..." button of the box header. It opens the sheet with the box actions. */
export function moreButton(box, shelves, rerender) {
  return h("button", { class: "icon-btn more-btn", type: "button", "data-box-more": "", "aria-label": COPY.moreActions, onclick: () => openMenu(box.name, menuRows(box, shelves, rerender)) }, icon("more"));
}
