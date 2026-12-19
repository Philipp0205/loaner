import { api } from "../api.js";
import { lendTag } from "../cellar/screen.js";
import { goBack } from "../nav/back.js";
import { boxParent } from "../nav/parent.js";
import { go, redraw } from "../state.js";
import { moveBody } from "../offline/pure.js";
import { toastSaved } from "../offline/status.js";
import { busy, h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { newInRoute } from "./add/pure.js";
import { colorPicker, emojiField, groupLend, sizePicker, transparentToggle } from "./form.js";
import { exampleHint, exampleTag } from "./example.js";
import { looseInserts, palette, slotCounts } from "./pure.js";
import { closeLid, closedHash, markOpen, onOpenRoute, openHash, openLid } from "./lid.js";
import { lidBand } from "./sizes.js";
import { qrButton, titleButton } from "./title-edit.js";
import { crateFront, isDark } from "./tile.js";
import { historyCard, loanBar, openSheet } from "./loan.js";
import { topDown } from "./topdown.js";

/** Back to where the person came from, else to the Cellar (owner) or the Shelf. */
function back(box) {
  goBack(boxParent(box));
}

/**
 * The box screen, #/box/:id. The crate front shows first, for everyone; tapping it opens the lid and shows the
 * top-down view of the inserts they may see. The loan history follows. A non-owner gets the sticky Borrow whole
 * box bar. The owner keeps the management actions below.
 */
export async function renderBox(id, { borrow = false, open = false } = {}) {
  // The cellar is started together with the box so the owner does not pay a second round trip. We cannot
  // know yet whether the box is ours, so a borrower costs one small unused request; its result and its
  // failure are ignored. For the owner, awaiting the same promise below still surfaces a cellar error.
  const cellar = api("GET", "/api/cellar");
  cellar.catch(() => {});
  const { box } = await api("GET", `/api/boxes/${id}`);
  // The open lid is its own route, so the redraw targets whichever of the two is on screen.
  const rerender = () => redraw(onOpenRoute() ? openHash(id) : closedHash(id));
  const hero = h("div", { class: "box-hero" });
  if (open) hero.append(closeButton(), topDown(box, rerender));
  else fillHero(hero, box, rerender);
  const head = h("div", { class: "box-head" }, h("button", { class: "link", type: "button", "data-back": "", onclick: () => back(box) }, "\u2190 Back"), hero);
  const title = h("div", { class: "box-title" });
  const parts = [head, title];
  showTitle(title, box);
  if (box.mine) {
    const { shelves } = await cellar;
    parts.push(addItemSection(box), putInSection(box, shelves, rerender), actionsSection(box, shelves, rerender));
  }
  parts.push(historyCard(box));
  const page = h("div", { class: "detail box-page", "data-box-page": box.id }, parts, box.mine ? null : loanBar(box));
  page.dataset.tab = box.mine ? "mine" : "shelf";
  page.dataset.parent = boxParent(box);
  if (borrow && !box.mine && box.lendable) afterMount(page, () => openSheet(box));
  return page;
}

/**
 * The closed hero: the crate front, then for the owner the lid button. The label button sits inside the crate front,
 * so it lines up with the drawn label, and the lid band does not reach the label slot. Tapping the lid swaps the
 * front for the top view.
 */
function fillHero(hero, box, rerender) {
  let opening = false;
  const front = crateFront(box);
  hero.append(front);
  const p = palette(box.color, isDark());
  const flap = h("span", { class: "lid-flap", style: `background:linear-gradient(${p.hi},${p.top});border-color:${p.edge}` });
  const band = lidBand(box.size);
  const u = (n) => `calc(${n} * 1cqw / 3)`;
  const place = band ? `;--lid-left:${u(band.left)};--lid-top:${u(band.top)};--lid-width:${u(band.width)};--lid-height:${u(band.height)}` : "";
  const lid = h("button", { class: "lid", type: "button", "data-lid": "", "aria-label": COPY.lidOpen, style: place.slice(1) }, flap);
  const open = () => {
    if (opening) return;
    opening = true;
    lid.disabled = true;
    // The top view is built only now, so a closed box does not fetch its insert thumbnails.
    const view = topDown(box, rerender);
    const swap = () => { markOpen(box.id); hero.replaceChildren(closeButton(), view); };
    openLid({ lid, from: front, to: view, swap });
  };
  lid.onclick = open;
  if (box.mine) front.append(titleButton(box, rerender));
  front.classList.add("tappable");
  front.addEventListener("click", (event) => { if (tapOpens(front, event.target)) open(); });
  hero.append(lid, h("p", { class: "muted small lid-hint", "data-lid-hint": "" }, COPY.lidHint));
}

/** True when a tap on the crate front should open the lid: not the label button, not the rename field. */
function tapOpens(front, target) {
  if (front.classList.contains("renaming")) return false;
  return !(target instanceof Element && target.closest("[data-box-title-edit], input"));
}

/** Shuts the lid: steps back to the closed route (see closeLid), which draws the crate front again. */
function closeButton() {
  return h("button", { class: "link lid-close", type: "button", "data-lid-close": "", onclick: closeLid }, COPY.lidClose);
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

/** The eyebrow with the Example tag, the hidden name heading, the count line and who it is from. */
function showTitle(title, box) {
  const { total, inside } = slotCounts(box.inserts);
  // replaceChildren turns a null argument into the text "null", so empty parts are filtered out first.
  title.replaceChildren(...[
    h("div", { class: "title-eyebrow" }, h("div", { class: "eyebrow muted small" }, COPY.eyebrow), exampleTag(box)),
    h("h1", { class: "sr-only", "data-box-title": "" }, box.name),
    exampleHint(box),
    h("p", { class: "muted", "data-box-count": "" }, COPY.headline(total, inside)),
    h("div", { class: "row" }, h("span", { class: "muted small", "data-box-color": box.color }, COPY.colorName[box.color] || box.color), box.mine ? lendTag(box) : null, h("span", { class: "muted small" }, box.mine ? COPY.yours : COPY.from(box.owner.name))),
    typeof box.note === "string" && box.note.trim() ? h("p", { class: "note", "data-box-note": "" }, box.note) : null,
  ].filter(Boolean));
}

/** The owner's primary Add item button, with an invitation when the box is empty. It opens the item form in this box. */
function addItemSection(box) {
  const button = h("button", { class: "primary block", type: "button", "data-box-add": "", onclick: () => go(newInRoute(box.id)) }, COPY.addItem);
  return h("section", { class: "stack box-add" }, box.inserts.length ? null : h("p", { class: "muted", "data-box-empty-add": "" }, COPY.emptyBoxAdd), button);
}

/** "Put an insert in": pick one of my loose inserts, from any shelf. It takes this box's shelf. */
function putInSection(box, shelves, rerender) {
  const loose = looseInserts(shelves);
  if (!loose.length) return h("p", { class: "muted", "data-no-loose": "" }, COPY.noLoose);
  const select = h("select", { id: "put-in-select", "aria-label": COPY.putInLabel },
    h("option", { value: "" }, COPY.putInChoose),
    loose.map((item) => h("option", { value: item.id }, item.name)));
  const add = h("button", { class: "primary", type: "button", "data-put-in": "", onclick: () => select.value && busy(add, async () => {
    const item = loose.find((entry) => entry.id === select.value);
    const result = await api("PUT", `/api/items/${select.value}/box`, moveBody(item, box.id, null));
    toastSaved(result, COPY.putInDone);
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
  const sizes = sizePicker(box.size, async (size) => {
    await api("PATCH", `/api/boxes/${box.id}`, { size });
    toast(COPY.sizeChanged);
    await rerender();
  }, "box-page-size");
  const clear = transparentToggle(box.transparent, async (transparent) => {
    await api("PATCH", `/api/boxes/${box.id}`, { transparent });
    toast(COPY.transparentChanged);
    await rerender();
  }, "box-page-transparent");
  const emoji = emojiField(box.emoji, async (value) => {
    await api("PATCH", `/api/boxes/${box.id}`, { emoji: value || null });
    toast(COPY.emojiChanged);
    await rerender();
  }, "box-page-emoji");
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
    sizes.node,
    clear.node,
    emoji.node,
    qrButton(box),
    h("label", { class: "field" }, h("span", null, COPY.shelfLabel), shelfSelect),
    lend.node, error, saveLend, del);
}
