import { api } from "../api.js";
import { tile } from "../browse.js";
import { insertCard } from "../cellar/screen.js";
import { shelf as shelfBoard } from "../eurobox/insert.js";
import { currentGroup, go, redraw } from "../state.js";
import { h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { looseBox } from "./pure.js";
import { crateFront } from "./tile.js";
import { topDown } from "./topdown.js";

/** Back to where the person came from, else to `fallback`. */
function back(fallback) {
  if (window.history.length > 1) window.history.back();
  else go(fallback);
}

/** The crate header of a virtual box: back link, the gray crate, and the name with the count line. No actions. */
function looseHead(box, fallback) {
  const hero = h("div", { class: "box-head" },
    h("button", { class: "link", type: "button", "data-back": "", onclick: () => back(fallback) }, COPY.back),
    h("div", { class: "box-hero" }, crateFront(box)));
  const title = h("div", { class: "box-title" },
    h("div", { class: "eyebrow muted small" }, COPY.eyebrow),
    h("div", { class: "title-label" }, h("h1", { "data-box-title": "" }, box.name)),
    h("p", { class: "muted", "data-box-count": "" }, COPY.inserts(box.count)),
    h("p", { class: "muted small", "data-loose-note": "" }, COPY.looseNote));
  return [hero, title];
}

/**
 * The loose inserts as the usual tiles (photo, status, suggested donation), under the top view. The tiles used to
 * sit on the Shelf itself, so this keeps the photo and the donation line one tap away. Empty when nothing is loose.
 */
function tilesSection(loose) {
  if (!loose.length) return null;
  return h("section", { "data-loose-tiles": "" }, h("h2", null, COPY.insertsHeading), shelfBoard(loose.map(tile)));
}

/**
 * The Shelf screen for the virtual loose box, #/shelf/loose. Same crate header and top view as a real box, with the
 * group's loose inserts and their Borrow or Ask buttons. No whole-box borrow, QR label, history or owner actions.
 */
export async function renderLooseShelf() {
  const group = currentGroup();
  const { loose } = group ? await api("GET", `/api/groups/${group.id}/shelf`) : { loose: [] };
  const box = looseBox(loose, COPY.looseBox) || { virtual: true, name: COPY.looseBox, color: "gray", mine: false, count: 0, inserts: [] };
  const page = h("div", { class: "detail box-page", "data-virtual-page": "shelf" }, looseHead(box, "#/shelf"), topDown(box), tilesSection(loose));
  page.dataset.tab = "shelf";
  return page;
}

/**
 * The Cellar screen for one shelf's virtual loose box, #/mine/shelf/:id/loose. The crate header, then the inserts
 * as the Cellar shows them (tag, Open, Edit, Pause), so nothing that worked on the shelf list is lost.
 */
export async function renderLooseCellar(shelfId) {
  const { shelves } = await api("GET", "/api/cellar");
  const shelf = shelves.find((s) => s.id === shelfId);
  const inserts = shelf ? shelf.inserts : [];
  const box = looseBox(inserts, COPY.looseBox, true) || { virtual: true, name: COPY.looseBox, color: "gray", mine: true, count: 0, inserts: [] };
  const rerender = () => redraw(`#/mine/shelf/${shelfId}/loose`);
  const list = inserts.length
    ? h("section", { "data-loose-inserts": "" }, shelfBoard(inserts.map((item) => insertCard(item, rerender)), "stack"))
    : h("p", { class: "muted" }, COPY.looseEmpty);
  const page = h("div", { class: "detail box-page", "data-virtual-page": "cellar" }, looseHead(box, "#/mine"), list);
  page.dataset.tab = "mine";
  return page;
}
