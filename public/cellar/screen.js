import { api } from "../api.js";
import { tabHead } from "../alerts/bell.js";
import { icon } from "../icons.js";
import { BOXES_COPY } from "../boxes/copy.js";
import { newBoxForm } from "../boxes/form.js";
import { crateList } from "../boxes/pure.js";
import { rackCrate } from "../boxes/tile.js";
import { LABELS_COPY } from "../labels/copy.js";
import { insertFrame, shelf as shelfBoard } from "../eurobox/insert.js";
import { photoEl } from "../photo.js";
import { toastSaved } from "../offline/status.js";
import { go, redraw, state } from "../state.js";
import { busy, h, skeletonList, statusPill, swrList, toast } from "../util.js";
import { CELLAR_COPY as COPY } from "./copy.js";
import { canDeleteShelf, lendState, moveId } from "./pure.js";

/** The Cellar tab: my shelves top to bottom, each with my inserts on it, private ones included. */
export async function renderCellar() {
  const add = h("button", { class: "primary", type: "button", onclick: () => go("#/mine/new") }, COPY.addItem);
  const rerender = () => redraw("#/mine");
  const list = h("div", { class: "swr-mount" });
  swrList(
    list,
    `cellar:${state.user.id}`,
    () => api("GET", "/api/cellar"),
    ({ shelves }) => [newShelfForm(rerender), ...shelves.map((s) => shelfSection(s, shelves, rerender))],
    () => skeletonList("card", 3),
  );
  return h("div", null, tabHead(COPY.title, add), labelsLink(), list);
}

/** The Print labels link under the Cellar header. It opens the sticker sheet. */
function labelsLink() {
  return h("p", { class: "cellar-tools" }, h("button", { type: "button", "data-print-labels": "", onclick: () => go("#/labels") }, LABELS_COPY.printLabels));
}

/** The "New shelf" button, which opens a one-field form in place. */
function newShelfForm(rerender) {
  const holder = h("div", { class: "shelf-new" });
  const open = h("button", { type: "button", "data-new-shelf": "", onclick: () => holder.replaceChildren(nameForm("", COPY.create, async (name) => {
    await api("POST", "/api/shelves", { name });
    toast(COPY.shelfCreated);
    await rerender();
  }, () => holder.replaceChildren(open))) }, COPY.newShelf);
  holder.append(open);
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
function shelfSection(shelf, shelves, rerender) {
  const head = h("div", { class: "shelf-head" });
  const boxForm = h("div", { class: "box-new" });
  const showHead = () => head.replaceChildren(h("h2", null, shelf.name), shelfActions(shelf, shelves, rerender, showRename, showBoxForm));
  // A new box opens straight away, so its empty state can invite to add the first item.
  const showBoxForm = () => boxForm.replaceChildren(newBoxForm(shelf, async (box) => {
    toast(BOXES_COPY.boxCreated);
    go(`#/box/${box.id}`);
  }, () => boxForm.replaceChildren()));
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

/** Rename, New box, move up, move down and delete. Delete shows only for an empty shelf that is not the last. */
function shelfActions(shelf, shelves, rerender, showRename, showBoxForm) {
  const ids = shelves.map((s) => s.id);
  const move = (delta, label) => {
    const button = h("button", { type: "button", "data-shelf-move": delta < 0 ? "up" : "down", disabled: moveId(ids, shelf.id, delta).join() === ids.join(), onclick: () => busy(button, async () => {
      await api("PUT", "/api/shelves/order", { ids: moveId(ids, shelf.id, delta) });
      await rerender();
    }) }, label);
    return button;
  };
  const rename = h("button", { type: "button", "data-shelf-rename": "", onclick: showRename }, COPY.rename);
  const newBox = h("button", { type: "button", "data-new-box": "", onclick: showBoxForm }, BOXES_COPY.newBox);
  const actions = [rename, newBox, move(-1, COPY.up), move(1, COPY.down)];

  if (canDeleteShelf(shelf, shelves)) {
    const del = h("button", { class: "danger", type: "button", "data-shelf-delete": "", onclick: () => {
      if (!confirm(COPY.removeConfirm(shelf.name))) return;
      busy(del, async () => {
        await api("DELETE", `/api/shelves/${shelf.id}`);
        toast(COPY.shelfDeleted);
        await rerender();
      });
    } }, COPY.remove);
    actions.push(del);
  }
  return h("div", { class: "shelf-actions", role: "group", "aria-label": COPY.menuLabel(shelf.name) }, actions);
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
