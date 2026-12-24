import { api } from "../api.js";
import { lendTag } from "../cellar/screen.js";
import { goBack } from "../nav/back.js";
import { boxParent } from "../nav/parent.js";
import { redraw } from "../state.js";
import { h } from "../util.js";
import { moreButton } from "./actions.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { slotCounts } from "./pure.js";
import { exampleTag } from "./example.js";
import { closeLid, closedHash, markOpen, noteOpen, onOpenRoute, openHash, openLid, returnLid, takeLidReturn } from "./lid.js";
import { asideLid, lidButton } from "./lid-ui.js";
import { titleButton } from "./title-edit.js";
import { crateFront } from "./tile.js";
import { loanBar, openSheet } from "./loan.js";
import { topDown } from "./topdown.js";

/** Back to where the person came from, else to the Cellar (owner) or the Shelf. */
function back(box) {
  goBack(boxParent(box));
}

/**
 * The box screen, #/box/:id. The crate front shows first, for everyone; tapping it opens the lid and shows the
 * top-down view of the inserts they may see. Every other action sits behind the "..." sheet. A non-owner gets the
 * sticky Borrow whole box bar once the lid is open.
 */
export async function renderBox(id, { borrow = false, open = false } = {}) {
  // The cellar is started together with the box so the owner does not pay a second round trip. We cannot
  // know yet whether the box is ours, so a borrower costs one small unused request; its result and its
  // failure are ignored. For the owner, awaiting the same promise below still surfaces a cellar error.
  const returning = !open && takeLidReturn(id);
  if (open) noteOpen(id);
  const cellar = api("GET", "/api/cellar");
  cellar.catch(() => {});
  const { box } = await api("GET", `/api/boxes/${id}`);
  // The open lid is its own route, so the redraw targets whichever of the two is on screen.
  const rerender = () => redraw(onOpenRoute() ? openHash(id) : closedHash(id));
  const hero = h("div", { class: "box-hero" });
  // A borrower gets the Borrow whole box bar only once the lid is off, so the closed box has none.
  let page = null;
  const showBar = () => { if (!box.mine) page.append(loanBar(box)); };
  if (open) hero.append(asideLid(box, closeLid), topDown(box, rerender));
  else fillHero(hero, box, rerender, showBar, returning);
  const shelves = box.mine ? (await cellar).shelves : [];
  const topBar = h("div", { class: "box-bar" },
    h("button", { class: "link", type: "button", "data-back": "", onclick: () => back(box) }, "\u2190 Back"),
    moreButton(box, shelves, rerender));
  const head = h("div", { class: "box-head" }, topBar, hero);
  const title = h("div", { class: "box-title" });
  showTitle(title, box);
  page = h("div", { class: "detail box-page", "data-box-page": box.id }, head, title);
  if (open) showBar();
  page.dataset.tab = box.mine ? "mine" : "shelf";
  page.dataset.parent = boxParent(box);
  if (borrow && !box.mine && box.lendable) afterMount(page, () => openSheet(box));
  return page;
}

/**
 * The closed hero: the crate front, then the lid button over it. The label button sits inside the crate front,
 * so it lines up with the drawn label, and the lid band does not reach the label slot. Tapping the lid or the
 * front lifts the lid off (see lid.js) and shows the top view.
 */
function fillHero(hero, box, rerender, onOpen, returning) {
  let opening = false;
  const front = crateFront(box);
  hero.append(front);
  const lid = lidButton(box);
  const open = () => {
    if (opening) return;
    opening = true;
    lid.disabled = true;
    // The top view is built only now, so a closed box does not fetch its insert thumbnails.
    const view = topDown(box, rerender);
    const swap = () => { markOpen(box.id); hero.replaceChildren(asideLid(box, closeLid), view); onOpen(); };
    openLid({ lid, hero, to: view, swap });
  };
  lid.onclick = open;
  if (box.mine) front.append(titleButton(box, rerender));
  front.classList.add("tappable");
  front.addEventListener("click", (event) => { if (tapOpens(front, event.target)) open(); });
  hero.append(lid);
  // Coming back from the open route: the lid starts set aside and drops onto the box once the page is on screen.
  if (returning) afterMount(hero, () => returnLid({ lid, hero, front }));
}

/** True when a tap on the crate front should open the lid: not the label button, not the rename field. */
function tapOpens(front, target) {
  if (front.classList.contains("renaming")) return false;
  return !(target instanceof Element && target.closest("[data-box-title-edit], input"));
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

/** The name heading (hidden, the label shows it), one status line and at most two chips. */
function showTitle(title, box) {
  const { total, inside } = slotCounts(box.inserts);
  const who = box.mine ? lendTag(box) : h("span", { class: "muted small" }, COPY.from(box.owner.name));
  title.replaceChildren(
    h("h1", { class: "sr-only", "data-box-title": "" }, box.name),
    h("div", { class: "title-eyebrow" }, h("p", { class: "muted", "data-box-count": "" }, COPY.headline(total, inside)), exampleTag(box)),
    h("div", { class: "row" }, h("span", { class: "muted small", "data-box-color": box.color }, COPY.colorName[box.color] || box.color), who));
}
