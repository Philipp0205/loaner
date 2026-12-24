import { api } from "../api.js";
import { tabHead } from "../alerts/bell.js";
import { icon } from "../icons.js";
import { BOXES_COPY } from "../boxes/copy.js";
import { newBoxForm } from "../boxes/form.js";
import { crateList } from "../boxes/pure.js";
import { NAV_COPY } from "../nav/copy.js";
import { sideSwitch } from "../nav/switch.js";
import { rackCrate } from "../boxes/tile.js";
import { insertFrame, shelf as shelfBoard } from "../eurobox/insert.js";
import { photoEl } from "../photo.js";
import { toastSaved } from "../offline/status.js";
import { go, redraw, state } from "../state.js";
import { busy, h, skeletonList, statusPill, swrList, toast } from "../util.js";
import { CELLAR_COPY as COPY } from "./copy.js";
import { openMenu } from "./menu.js";
import { onLongPress } from "./press.js";
import { lendState, moveId, shelfActionKeys } from "./pure.js";

/** The Cellar tab: my shelves top to bottom, each with my inserts on it, private ones included. */
export async function renderCellar() {
  const rerender = () => redraw("#/mine");
  // What the + sheet can reach on the drawn list: the shelves and their open-the-box-form functions.
  const live = { shelves: [], newShelf: () => {}, newBox: new Map() };
  const add = h("button", { class: "icon-btn add-btn", type: "button", "data-add": "", "aria-label": COPY.add, onclick: () => openAddMenu(live) }, icon("plus"));
  const list = h("div", { class: "swr-mount" });
  swrList(
    list,
    `cellar:${state.user.id}`,
    () => api("GET", "/api/cellar"),
    ({ shelves }) => {
      live.shelves = shelves;
      live.newBox = new Map();
      return [newShelfForm(live, rerender), ...shelves.map((s) => shelfSection(s, shelves, rerender, live))];
    },
    () => skeletonList("card", 3),
  );
  return h("div", null, tabHead(NAV_COPY.shelfTitle, add), sideSwitch("mine"), list);
}

/** The + sheet: New box, Add item, New shelf. With several shelves, New box first asks which shelf. */
function openAddMenu(live) {
  const pickShelf = () => openMenu(COPY.pickShelf, live.shelves.map((s) => ({ label: s.name, key: `shelf-${s.id}`, run: () => live.newBox.get(s.id)?.() })));
  openMenu(COPY.addTitle, [
    { label: COPY.newBox, key: "new-box", run: () => (live.shelves.length === 1 ? live.newBox.get(live.shelves[0].id)?.() : pickShelf()) },
    { label: COPY.addItem, key: "add-item", run: () => go("#/mine/new") },
    { label: COPY.newShelf, key: "new-shelf", run: () => live.newShelf() },
  ]);
}

/** The holder for the one-field "New shelf" form, which the + sheet opens in place. */
function newShelfForm(live, rerender) {
  const holder = h("div", { class: "shelf-new" });
  const close = () => holder.replaceChildren();
  live.newShelf = () => {
    holder.replaceChildren(nameForm("", COPY.create, async (name) => {
      await api("POST", "/api/shelves", { name });
      toast(COPY.shelfCreated);
      await rerender();
    }, close));
    holder.querySelector("input")?.focus();
  };
  return holder;
}

/** A small inline form with one name field. `onSave(name)` may throw; the message shows under the field. */
function nameForm(value, label, onSave, onCancel) {
  const input = h("input", { type: "text", maxlength: "40", required: true, "aria-label": COPY.shelfNameLabel, "data-shelf-name": "", value });
  const error = h("p", { class: "error-text", role: "alert" });
  const submit = h("button", { class: "primary", type: "submit" }, label);
  const form = h("form", { class: "shelf-form" }, input, submit, h("button", { type: "button", onclick: onCancel }, COPY.cancel), error);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(submit, async () => {
      try {
        await onSave(input.value);
      } catch (e) {
        error.textContent = e.message;
      }
    });
  });
  return form;
}

/** One shelf: its name and actions on top, then its boxes as crate fronts, the loose inserts in a virtual crate last. */
function shelfSection(shelf, shelves, rerender, live) {
  const head = h("div", { class: "shelf-head" });
  const boxForm = h("div", { class: "box-new" });
  const showHead = () => {
    const name = h("button", { type: "button", class: "shelf-name", "data-shelf-name-btn": "", "aria-haspopup": "dialog", onclick: () => openShelfMenu(shelf, shelves, rerender, showRename, showBoxForm) }, shelf.name);
    onLongPress(name, () => openShelfMenu(shelf, shelves, rerender, showRename, showBoxForm));
    head.replaceChildren(h("h2", null, name));
  };
  // A new box opens straight away, so its empty state can invite to add the first item.
  const showBoxForm = () => {
    boxForm.replaceChildren(newBoxForm(shelf, async (box) => {
      toast(BOXES_COPY.boxCreated);
      go(`#/box/${box.id}`);
    }, () => boxForm.replaceChildren()));
    boxForm.querySelector("input")?.focus();
  };
  live.newBox.set(shelf.id, showBoxForm);
  const showRename = () => head.replaceChildren(nameForm(shelf.name, COPY.save, async (name) => {
    await api("PATCH", `/api/shelves/${shelf.id}`, { name });
    toast(COPY.shelfRenamed);
    await rerender();
  }, showHead));
  showHead();
  const crateBoxes = crateList(shelf.boxes || [], shelf.inserts, BOXES_COPY.looseBox, true);
  const crates = crateBoxes.length ? shelfBoard(crateBoxes.map((box) => rackCrate(box, `#/mine/shelf/${shelf.id}/loose`)), "crates") : null;
  const empty = !crates ? h("p", { class: "muted shelf-empty" }, COPY.emptyShelf) : null;
  return h("section", { class: "cellar-shelf", "data-shelf-id": shelf.id, "aria-label": shelf.name }, head, boxForm, crates, empty);
}

/** The sheet behind a shelf name: Rename, New box, Move up/down (only where possible), Print labels, Delete (empty shelf, not the last). */
function openShelfMenu(shelf, shelves, rerender, showRename, showBoxForm) {
  const ids = shelves.map((s) => s.id);
  const move = (delta) => async () => {
    await api("PUT", "/api/shelves/order", { ids: moveId(ids, shelf.id, delta) });
    await rerender();
  };
  const remove = async () => {
    if (!confirm(COPY.removeConfirm(shelf.name))) return;
    await api("DELETE", `/api/shelves/${shelf.id}`);
    toast(COPY.shelfDeleted);
    await rerender();
  };
  const rows = {
    rename: { label: COPY.rename, run: showRename },
    "new-box": { label: BOXES_COPY.newBox, run: showBoxForm },
    up: { label: COPY.up, run: move(-1) },
    down: { label: COPY.down, run: move(1) },
    labels: { label: COPY.printLabels, run: () => go("#/labels") },
    delete: { label: COPY.remove, danger: true, run: remove },
  };
  openMenu(shelf.name, shelfActionKeys(shelf, shelves).map((key) => ({ key, ...rows[key] })));
}

/** The Private or Lendable tag on an insert. Private ones carry a lock glyph and a muted look. */
export function lendTag(item) {
  const kind = lendState(item);
  return h("span", { class: `lend-tag ${kind}`, "data-lend-tag": kind },
    kind === "private" ? icon("lock") : null, kind === "private" ? COPY.private : COPY.lendable);
}

/** One insert on a shelf, with its tag and the usual actions. */
export function insertCard(item, rerender) {
  const toggle = h("button", { type: "button", onclick: () => busy(toggle, async () => {
    const result = await api("PATCH", `/api/items/${item.id}`, { available: !item.available });
    toastSaved(result, item.available ? "Paused" : "Available again");
    await rerender();
  }) }, item.available ? "Pause" : "Make available");
  const groupNames = item.groupIds.map((id) => (state.groups.find((g) => g.id === id) || { name: "?" }).name).join(", ");
  const where = item.lendable ? COPY.shared(groupNames || "no group") : COPY.privateHint;
  return h("article", { class: `card${item.lendable ? "" : " is-private"}`, "data-item": item.id },
    h("div", { class: "req-head" },
      h("div", { class: "thumb" }, insertFrame(photoEl(item, "", true))),
      h("div", { class: "grow" }, h("h3", null, item.name), lendTag(item), h("p", { class: "req-meta" }, where), item.category ? h("p", { class: "req-meta", "data-category": "" }, item.category) : null, statusPill(item)),
    ),
    h("div", { class: "acts" },
      h("button", { type: "button", onclick: () => go(`#/item/${item.id}`) }, "Open"),
      h("button", { type: "button", onclick: () => go(`#/mine/edit/${item.id}`) }, "Edit"),
      toggle,
    ),
  );
}
