/** Logic for adding items into a box or an insert that needs no DOM, so it can be unit tested. */

/**
 * The choices of the "Where in the box" select after "Loose in the box": one per top-level item of the box.
 * The item being edited is left out, and an item that holds items itself gets no choices (one level only).
 */
export function insertOptions(inserts, { selfId = null, holdsItems = false } = {}) {
  if (holdsItems) return [];
  return inserts.filter((insert) => insert.id !== selfId).map((insert) => ({ value: insert.id, label: insert.name }));
}

/** The insert id to keep selected after the options changed: the wanted one if it is still offered, else "" (loose). */
export function keepInsert(options, wanted) {
  return options.some((option) => option.value === wanted) ? wanted : "";
}

/** The first names of an insert's contents and how many more there are, or null for an empty insert. */
export function contentsSummary(contents, max = 2) {
  if (!contents || !contents.length) return null;
  return { names: contents.slice(0, max).map((entry) => entry.name), more: Math.max(0, contents.length - max) };
}

/**
 * The form values after "Add and add another": name, note, photos and donation are cleared, everything else
 * (category, box, insert, lend switch and groups) stays. `fields` is { name, note, wantsDonation, amount, photos }.
 */
export function afterAddAnother(fields) {
  return { ...fields, name: "", note: "", wantsDonation: false, amount: "", photos: [] };
}

/**
 * What a save must do about the place of an item: { box, insertId, sendShelf }. `box` is "keep" when the box and
 * the insert are unchanged, else the box id (or null to take it out) to PUT. A box choice means the shelf is not sent.
 */
export function placePlan(current, chosen) {
  const boxId = chosen.boxId || null;
  const insertId = boxId ? chosen.insertId || null : null;
  const same = boxId === (current.boxId || null) && insertId === (current.insertId || null);
  return { box: same ? "keep" : boxId, insertId, sendShelf: boxId === null };
}

/** Where a saved new item goes: back to its box page when it was added in a box, else to its own page. */
export function savedTarget(boxId, itemId) {
  return boxId ? `#/box/${boxId}` : `#/item/${itemId}`;
}

/** The route that opens the new item form in a box, and in one of its inserts when insertId is given. */
export function newInRoute(boxId, insertId = null) {
  return insertId ? `#/mine/new/in/${boxId}/${insertId}` : `#/mine/new/in/${boxId}`;
}
