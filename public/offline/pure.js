// Pure offline logic: no DOM, no IndexedDB. Unit tested with node:test.

const BOX_PATH = /^\/api\/items\/([^/]+)\/box$/;
const ITEM_PATH = /^\/api\/items\/([^/]+)$/;
const isText = (v) => typeof v === "string";

/** True when a write may wait in the outbox: put in or take out of a box, or the cellar lend switch. */
export function isQueueable(method, path, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  if (method === "PUT" && BOX_PATH.test(path)) {
    const { boxId, expectBoxId } = body;
    return (boxId === null || isText(boxId)) && (expectBoxId === undefined || expectBoxId === null || isText(expectBoxId));
  }
  if (method === "PATCH" && ITEM_PATH.test(path) && path !== "/api/items/mine") {
    const keys = Object.keys(body);
    return keys.length === 1 && keys[0] === "available" && typeof body.available === "boolean";
  }
  return false;
}

/** The small copy of an insert a queued move carries, so a put in can be drawn before the server has it. */
export function snapshot(item) {
  const { id, name, hasPhoto, photoIds, photoVersion, lendable, available, status } = item;
  return { id, name, hasPhoto, photoIds, photoVersion, lendable, available, status };
}

/** The body of a box move: the target, the box the item is in now (null when loose) and the snapshot. */
export function moveBody(item, boxId, expectBoxId = item.boxId ?? null) {
  return { boxId, expectBoxId, item: snapshot(item) };
}

/** One outbox record. `key` is the idempotency key, `label` the item name for the conflict note. */
export function makeRecord({ method, path, body, key, at, label }) {
  return { key, method, path, body, at, label: label || "That item", tries: 0 };
}

/** The item id a record is about. */
function itemOf(record) {
  const match = BOX_PATH.exec(record.path) || ITEM_PATH.exec(record.path);
  return match ? match[1] : null;
}

const isMove = (record) => BOX_PATH.test(record.path);

/** A new status for an insert after the lend switch. A lent item stays lent. */
function withAvailable(insert, available) {
  const status = insert.status === "lent" ? "lent" : available ? "available" : "paused";
  return { ...insert, available, status };
}

/** The insert with this id in a list, or undefined. */
const findIn = (list, id) => (list || []).find((insert) => insert.id === id);

/** Applies a record to one list of inserts: patch the lend switch if the insert is there. */
function patchList(list, record) {
  return (list || []).map((insert) => (insert.id === itemOf(record) ? withAvailable(insert, record.body.available) : insert));
}

/** Overlay for "/api/boxes/:id": an insert leaves this box, or joins it (drawn from body.item). */
function onBox(box, record) {
  const id = itemOf(record);
  if (!isMove(record)) return { ...box, inserts: patchList(box.inserts, record) };
  let inserts = box.inserts || [];
  if (record.body.boxId !== box.id) inserts = inserts.filter((insert) => insert.id !== id);
  else if (!findIn(inserts, id) && record.body.item) inserts = [{ ...record.body.item, boxId: box.id }, ...inserts];
  return { ...box, inserts, count: inserts.length };
}

/** Overlay for one shelf of "/api/cellar". */
function onShelfMove(shelves, record) {
  const id = itemOf(record);
  const target = record.body.boxId;
  let found = null;
  let home = null;
  for (const shelf of shelves) {
    const inLoose = findIn(shelf.inserts, id);
    const inBox = shelf.boxes.map((box) => findIn(box.inserts, id)).find(Boolean);
    if (inLoose || inBox) {
      found = inLoose || inBox;
      home = shelf;
    }
  }
  found = found || record.body.item || null;
  if (!found) return shelves;
  const moved = { ...found, boxId: target };
  const targetShelf = shelves.find((shelf) => shelf.boxes.some((box) => box.id === target));
  const landing = target === null ? home : targetShelf;
  if (!landing) return shelves;
  return shelves.map((shelf) => {
    const boxes = shelf.boxes.map((box) => {
      let inserts = box.inserts.filter((insert) => insert.id !== id);
      if (box.id === target) inserts = [moved, ...inserts];
      return { ...box, inserts, count: inserts.length };
    });
    let loose = (shelf.inserts || []).filter((insert) => insert.id !== id);
    if (target === null && shelf === landing) loose = [moved, ...loose];
    return { ...shelf, boxes, inserts: loose };
  });
}

/** Overlay for the lend switch on "/api/cellar". */
function onShelfAvailable(shelves, record) {
  return shelves.map((shelf) => ({
    ...shelf,
    inserts: patchList(shelf.inserts, record),
    boxes: shelf.boxes.map((box) => ({ ...box, inserts: patchList(box.inserts, record) })),
  }));
}

/** Overlay for "/api/items/:id". */
function onItem(data, record) {
  if (!data.item || data.item.id !== itemOf(record)) return data;
  if (isMove(record)) return { ...data, item: { ...data.item, boxId: record.body.boxId } };
  return { ...data, item: withAvailable(data.item, record.body.available) };
}

/** One record laid over one response. Never mutates `data`. */
function applyOne(path, data, record) {
  if (!data || typeof data !== "object") return data;
  if (path === "/api/cellar" && Array.isArray(data.shelves)) {
    const shelves = isMove(record) ? onShelfMove(data.shelves, record) : onShelfAvailable(data.shelves, record);
    return { ...data, shelves };
  }
  const boxMatch = /^\/api\/boxes\/([^/?]+)$/.exec(path);
  if (boxMatch && data.box && data.box.id === boxMatch[1]) return { ...data, box: onBox(data.box, record) };
  const itemMatch = /^\/api\/items\/([^/?]+)$/.exec(path);
  if (itemMatch && itemMatch[1] !== "mine") return onItem(data, record);
  return data;
}

/** Overlays the queued records, in order, on a GET response so the screen shows what the person did. */
export function applyPending(path, data, records) {
  const clean = path.split("?")[0];
  return (records || []).reduce((now, record) => applyOne(clean, now, record), data);
}

/** Wait before the next try: 5 s, then 15 s, then 60 s at most. */
export function nextDelay(tries) {
  if (tries <= 1) return 5000;
  if (tries === 2) return 15000;
  return 60000;
}

/** What a sync reply means. 401 during sync is a retry: sync never signs anyone out. */
export function outcome(status) {
  if (status >= 200 && status < 300) return "done";
  if ([400, 403, 404, 409, 422].includes(status)) return "conflict";
  return "retry";
}
