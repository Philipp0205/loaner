import { api } from "../api.js";
import { lendTag } from "../cellar/screen.js";
import { goBack } from "../nav/back.js";
import { boxParent } from "../nav/parent.js";
import { redraw } from "../state.js";
import { h } from "../util.js";
import { moreButton } from "./actions.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { palette, slotCounts } from "./pure.js";
import { exampleTag } from "./example.js";
import { closeLid, closedHash, markOpen, onOpenRoute, openHash, openLid } from "./lid.js";
import { lidBand } from "./sizes.js";
import { titleButton } from "./title-edit.js";
import { crateFront, isDark } from "./tile.js";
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
  const cellar = api("GET", "/api/cellar");
  cellar.catch(() => {});
  const { box } = await api("GET", `/api/boxes/${id}`);
  // The open lid is its own route, so the redraw targets whichever of the two is on screen.
  const rerender = () => redraw(onOpenRoute() ? openHash(id) : closedHash(id));
  const hero = h("div", { class: "box-hero" });
  // A borrower gets the Borrow whole box bar only once the lid is off, so the closed box has none.
  let page = null;
  const showBar = () => { if (!box.mine) page.append(loanBar(box)); };
  if (open) hero.append(closeButton(), topDown(box, rerender));
  else fillHero(hero, box, rerender, showBar);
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
 * The closed hero: the crate front, then for the owner the lid button. The label button sits inside the crate front,
 * so it lines up with the drawn label, and the lid band does not reach the label slot. Tapping the lid swaps the
 * front for the top view.
 */
function fillHero(hero, box, rerender, onOpen) {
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
    const swap = () => { markOpen(box.id); hero.replaceChildren(closeButton(), view); onOpen(); };
    openLid({ lid, from: front, to: view, swap });
  };
  lid.onclick = open;
  if (box.mine) front.append(titleButton(box, rerender));
  front.classList.add("tappable");
  front.addEventListener("click", (event) => { if (tapOpens(front, event.target)) open(); });
  hero.append(lid);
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

/** The name heading (hidden, the label shows it), one status line and at most two chips. */
function showTitle(title, box) {
  const { total, inside } = slotCounts(box.inserts);
  const who = box.mine ? lendTag(box) : h("span", { class: "muted small" }, COPY.from(box.owner.name));
  title.replaceChildren(
    h("h1", { class: "sr-only", "data-box-title": "" }, box.name),
    h("div", { class: "title-eyebrow" }, h("p", { class: "muted", "data-box-count": "" }, COPY.headline(total, inside)), exampleTag(box)),
    h("div", { class: "row" }, h("span", { class: "muted small", "data-box-color": box.color }, COPY.colorName[box.color] || box.color), who));
}
