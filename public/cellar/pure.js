/** Logic for the Cellar that needs no DOM, so it can be unit tested. */

/** A new id order with `id` moved by `delta` places (-1 up, +1 down), clamped to the ends. */
export function moveId(ids, id, delta) {
  const from = ids.indexOf(id);
  if (from < 0) return ids.slice();
  const to = Math.max(0, Math.min(ids.length - 1, from + delta));
  const next = ids.slice();
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** Whether a shelf can be deleted: it holds no inserts and no boxes, and it is not the last shelf. */
export function canDeleteShelf(shelf, shelves) {
  return shelf.inserts.length === 0 && (shelf.boxes || []).length === 0 && shelves.length > 1;
}

/** The actions the shelf sheet offers, in order. Move up/down are left out where they cannot move. */
export function shelfActionKeys(shelf, shelves) {
  const ids = shelves.map((s) => s.id);
  const keys = ["rename", "new-box"];
  if (ids.indexOf(shelf.id) > 0) keys.push("up");
  if (ids.indexOf(shelf.id) >= 0 && ids.indexOf(shelf.id) < ids.length - 1) keys.push("down");
  keys.push("labels");
  if (canDeleteShelf(shelf, shelves)) keys.push("delete");
  return keys;
}

/** "private" or "lendable", for the tag on an insert. */
export function lendState(item) {
  return item.lendable ? "lendable" : "private";
}

/** The lend part of an item save: the switch and the groups picked. The server needs a group only when lending. */
export function lendFields(lendable, groupIds) {
  return { lendable: !!lendable, groupIds: [...groupIds] };
}

/** The shelf an item form starts on: the item's own, else the first shelf. Empty when there are none. */
export function startShelf(shelves, item) {
  if (item && shelves.some((shelf) => shelf.id === item.shelfId)) return item.shelfId;
  return shelves.length ? shelves[0].id : "";
}
