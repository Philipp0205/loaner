import { api } from "../api.js";
import { tile } from "../browse.js";
import { lendTag } from "../cellar/screen.js";
import { shelf as shelfBoard } from "../eurobox/insert.js";
import { go, redraw } from "../state.js";
import { LABELS_COPY } from "../labels/copy.js";
import { openLabelSheet } from "../labels/sheet.js";
import { busy, h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { colorPicker, groupLend, renameForm } from "./form.js";
import { exampleHint, exampleTag } from "./example.js";
import { looseInserts, slotCounts } from "./pure.js";
import { crateFront } from "./tile.js";
import { historyCard, loanBar, openSheet } from "./loan.js";
import { topDown } from "./topdown.js";

/** Back to where the person came from, else to the Cellar. */
function back(box) {
  if (window.history.length > 1) window.history.back();
  else go(box.mine ? "#/mine" : "#/shelf");
}

/**
 * The open-box screen, #/box/:id. Everyone sees the crate header, the top-down view of the inserts they may see
 * and the loan history. A non-owner gets the sticky Borrow whole box bar. The owner keeps the management actions
 * below the top-down view.
 */
export async function renderBox(id, { borrow = false } = {}) {
  // The cellar is started together with the box so the owner does not pay a second round trip. We cannot
  // know yet whether the box is ours, so a borrower costs one small unused request; its result and its
  // failure are ignored. For the owner, awaiting the same promise below still surfaces a cellar error.
  const cellar = api("GET", "/api/cellar");
  cellar.catch(() => {});
  const { box } = await api("GET", `/api/boxes/${id}`);
  const rerender = () => redraw(`#/box/${id}`);
  const head = h("div", { class: "box-head" }, h("button", { class: "link", type: "button", "data-back": "", onclick: () => back(box) }, "\u2190 Back"), h("div", { class: "box-hero" }, crateFront(box)));
  const title = h("div", { class: "box-title" });
  const parts = [head, title, topDown(box)];
  showTitle(title, box, rerender);
  if (box.mine) {
    const { shelves } = await cellar;
    parts.push(insertsSection(box, rerender), putInSection(box, shelves, rerender), actionsSection(box, shelves, rerender));
  }
  parts.push(historyCard(box));
  const page = h("div", { class: "detail box-page", "data-box-page": box.id }, parts, box.mine ? null : loanBar(box));
  page.dataset.tab = box.mine ? "mine" : "shelf";
  if (borrow && !box.mine && box.lendable) afterMount(page, () => openSheet(box));
  return page;
}

/**
 * Runs fn once the node is on screen. The route change swaps the page in after a short transition, and a sheet
 * opened before that would sit on the old screen. Gives up after about a second.
 */
function afterMount(node, fn) {
  let frames = 0;
  const wait = () => {
    if (node.isConnected) fn();
    else if ((frames += 1) < 90) requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}

/** The name with the color, the count line and who it is from, plus the Rename action for the owner. */
function showTitle(title, box, rerender) {
  const { total, inside } = slotCounts(box.inserts);
  // replaceChildren turns a null argument into the text "null", so empty parts are filtered out first.
  const normal = () => title.replaceChildren(...[
    h("div", { class: "eyebrow muted small" }, COPY.eyebrow),
    h("div", { class: "title-label" }, h("h1", { "data-box-title": "" }, box.name), exampleTag(box)),
    exampleHint(box),
    h("p", { class: "muted", "data-box-count": "" }, COPY.headline(total, inside)),
    h("div", { class: "row" }, h("span", { class: "muted small", "data-box-color": box.color }, COPY.colorName[box.color] || box.color), box.mine ? lendTag(box) : null, h("span", { class: "muted small" }, box.mine ? COPY.yours : COPY.from(box.owner.name))),
    typeof box.note === "string" && box.note.trim() ? h("p", { class: "note", "data-box-note": "" }, box.note) : null,
    box.mine ? h("div", { class: "shelf-actions" }, h("button", { type: "button", "data-box-rename": "", onclick: rename }, COPY.rename), h("button", { type: "button", "data-box-label": "", onclick: () => openLabelSheet(box) }, LABELS_COPY.qrLabel)) : null,
  ].filter(Boolean));
  const rename = () => title.replaceChildren(renameForm(box.name, async (name) => {
    await api("PATCH", `/api/boxes/${box.id}`, { name });
    toast(COPY.renamed);
    await rerender();
  }, normal));
  normal();
}

/** The inserts in the box as the usual tiles. The owner gets Take out under each one. */
function insertsSection(box, rerender) {
  const tiles = box.inserts.map((item) => {
    const cell = h("div", { class: "box-insert", "data-box-insert": item.id }, tile(item));
    if (box.mine) {
      const out = h("button", { type: "button", "data-take-out": item.id, onclick: () => busy(out, async () => {
        await api("PUT", `/api/items/${item.id}/box`, { boxId: null });
        toast(COPY.takenOut);
        await rerender();
      }) }, COPY.takeOut);
      cell.append(out);
    }
    return cell;
  });
  return h("section", { "data-box-inserts": "" }, h("h2", null, COPY.insertsHeading),
    tiles.length ? shelfBoard(tiles) : h("p", { class: "muted" }, box.mine ? COPY.emptyBox : COPY.emptyBoxOther));
}

/** "Put an insert in": pick one of my loose inserts, from any shelf. It takes this box's shelf. */
function putInSection(box, shelves, rerender) {
  const loose = looseInserts(shelves);
  if (!loose.length) return h("p", { class: "muted", "data-no-loose": "" }, COPY.noLoose);
  const select = h("select", { id: "put-in-select", "aria-label": COPY.putInLabel },
    h("option", { value: "" }, COPY.putInChoose),
    loose.map((item) => h("option", { value: item.id }, item.name)));
  const add = h("button", { class: "primary", type: "button", "data-put-in": "", onclick: () => select.value && busy(add, async () => {
    await api("PUT", `/api/items/${select.value}/box`, { boxId: box.id });
    toast(COPY.putInDone);
    await rerender();
  }) }, COPY.putIn);
  return h("section", { class: "stack" }, h("h2", null, COPY.putIn), h("div", { class: "shelf-form" }, select, add));
}

/** Owner actions: color, shelf, lend switch with groups, delete. */
function actionsSection(box, shelves, rerender) {
  const colors = colorPicker(box.color, async (color) => {
    await api("PATCH", `/api/boxes/${box.id}`, { color });
    toast(COPY.colorChanged);
    await rerender();
  }, "box-page-color");
  const shelfSelect = h("select", { id: "box-shelf", "data-box-shelf": "" }, shelves.map((s) => h("option", { value: s.id }, s.name)));
  shelfSelect.value = box.shelfId;
  shelfSelect.addEventListener("change", async () => {
    await api("PATCH", `/api/boxes/${box.id}`, { shelfId: shelfSelect.value });
    toast(COPY.shelfMoved);
    await rerender();
  });
  const lend = groupLend(box, "box-page");
  const error = h("p", { class: "error-text", role: "alert" });
  const saveLend = h("button", { type: "button", "data-save-lend": "", onclick: () => busy(saveLend, async () => {
    try {
      await api("PATCH", `/api/boxes/${box.id}`, lend.values());
      toast(COPY.lendSaved);
      await rerender();
    } catch (e) {
      error.textContent = e.message;
    }
  }) }, COPY.save);
  const del = h("button", { class: "danger block", type: "button", "data-box-delete": "", onclick: () => {
    if (!confirm(box.example ? COPY.exampleDeleteConfirm(box.name) : COPY.deleteConfirm(box.name))) return;
    busy(del, async () => {
      await api("DELETE", `/api/boxes/${box.id}`);
      toast(COPY.deleted);
      go("#/mine");
    });
  } }, COPY.deleteBox);
  return h("section", { class: "stack box-actions" },
    colors.node,
    h("label", { class: "field" }, h("span", null, COPY.shelfLabel), shelfSelect),
    lend.node, error, saveLend, del);
}
