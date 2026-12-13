import { api } from "../../api.js";
import { go } from "../../state.js";
import { h } from "../../util.js";
import { BOXES_COPY as COPY } from "../copy.js";
import { newInRoute } from "./pure.js";

/**
 * The "Inside this insert" part of an item page: links to the items inside it that the viewer may see, and for
 * the owner an Add item button that opens the form with this insert preselected. Null when there is nothing to show.
 * An item that sits inside an insert cannot hold items, so it gets no section. Only an owner whose item sits in a box can add.
 */
export function insideSection(item) {
  if (item.insertId) return null;
  const canAdd = item.mine && !!item.boxId;
  if (!canAdd && !item.contents.length) return null;
  const list = item.contents.length
    ? h("ul", { class: "inside-list", "data-inside-list": "" }, item.contents.map((entry) => h("li", null,
      h("a", { href: `#/item/${entry.id}`, "data-inside-item": entry.id }, entry.name))))
    : h("p", { class: "muted", "data-inside-empty": "" }, COPY.insideEmpty);
  const add = canAdd
    ? h("button", { class: "primary block", type: "button", "data-insert-add": "", onclick: () => go(newInRoute(item.boxId, item.id)) }, COPY.addItem)
    : null;
  return h("section", { class: "stack", "data-inside-insert": "" }, h("h2", null, COPY.insideInsert), list, add);
}

/** The "In <insert name>" line for an item inside an insert, or null. A hidden or missing insert gives no line. */
export async function inInsertLine(item) {
  if (!item.insertId) return null;
  try {
    const { item: insert } = await api("GET", `/api/items/${item.insertId}`);
    return h("p", { class: "muted", "data-in-insert": "" }, COPY.inInsert(insert.name));
  } catch {
    return null;
  }
}
