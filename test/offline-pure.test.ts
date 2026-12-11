import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { applyPending, isQueueable, makeRecord, moveBody, nextDelay, outcome } from "../public/offline/pure.js";

const ins = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, available: true, status: "available", boxId: null, ...extra });
const rec = (method: string, path: string, body: unknown, key = "k") => makeRecord({ method, path, body, key, at: 1, label: "Drill" });
const takeOut = (id: string) => rec("PUT", `/api/items/${id}/box`, { boxId: null, expectBoxId: "b1" });
const putIn = (id: string, boxId: string, item?: unknown) => rec("PUT", `/api/items/${id}/box`, { boxId, item });
const lend = (id: string, available: boolean) => rec("PATCH", `/api/items/${id}`, { available });

const cellar = () => ({
  shelves: [
    { id: "s1", boxes: [{ id: "b1", count: 2, inserts: [ins("a", { boxId: "b1" }), ins("b", { boxId: "b1" })] }, { id: "b2", count: 0, inserts: [] }], inserts: [ins("c")] },
    { id: "s2", boxes: [], inserts: [] },
  ],
});

test("offline pure: isQueueable allows only put in, take out and the lend switch", () => {
  assert.equal(isQueueable("PUT", "/api/items/i1/box", { boxId: null }), true);
  assert.equal(isQueueable("PUT", "/api/items/i1/box", { boxId: "b1", expectBoxId: null }), true);
  assert.equal(isQueueable("PUT", "/api/items/i1/box", { boxId: 5 }), false);
  assert.equal(isQueueable("PUT", "/api/items/i1/box", { boxId: "b1", expectBoxId: 3 }), false);
  assert.equal(isQueueable("PATCH", "/api/items/i1", { available: false }), true);
  assert.equal(isQueueable("PATCH", "/api/items/i1", { available: "no" }), false);
  assert.equal(isQueueable("PATCH", "/api/items/i1", { available: true, name: "x" }), false);
  assert.equal(isQueueable("POST", "/api/items", { name: "x" }), false);
  assert.equal(isQueueable("DELETE", "/api/items/i1", {}), false);
  assert.equal(isQueueable("PUT", "/api/items/i1/box", undefined), false);
});

test("offline pure: makeRecord fills the fields and starts at zero tries", () => {
  assert.deepEqual(rec("PATCH", "/api/items/i1", { available: true }, "key-1"), {
    key: "key-1", method: "PATCH", path: "/api/items/i1", body: { available: true }, at: 1, label: "Drill", tries: 0,
  });
  assert.equal(makeRecord({ method: "PUT", path: "/x", body: {}, key: "k", at: 2 }).label, "That item");
});

test("offline pure: a box page loses a taken out insert and gains a put in one, without mutating", () => {
  const data = { box: { id: "b1", count: 2, inserts: [ins("a"), ins("b")] } };
  const copy = JSON.parse(JSON.stringify(data));
  const out = applyPending("/api/boxes/b1", data, [takeOut("a")]);
  assert.deepEqual(out.box.inserts.map((i: { id: string }) => i.id), ["b"]);
  assert.equal(out.box.count, 1);
  const back = applyPending("/api/boxes/b1", out, [putIn("z", "b1", ins("z"))]);
  assert.deepEqual(back.box.inserts.map((i: { id: string }) => i.id), ["z", "b"]);
  assert.equal(back.box.inserts[0].boxId, "b1");
  assert.deepEqual(data, copy);
  const moved = applyPending("/api/boxes/b1", data, [putIn("a", "b2")]);
  assert.deepEqual(moved.box.inserts.map((i: { id: string }) => i.id), ["b"]);
  const lent = applyPending("/api/boxes/b1", data, [lend("b", false)]);
  assert.deepEqual([lent.box.inserts[1].available, lent.box.inserts[1].status], [false, "paused"]);
  assert.equal(applyPending("/api/boxes/b1/label", data, [takeOut("a")]), data);
});

test("offline pure: the cellar moves an insert between its box and the shelf's loose list", () => {
  const out = applyPending("/api/cellar", cellar(), [takeOut("a")]);
  assert.deepEqual(out.shelves[0].boxes[0].inserts.map((i: { id: string }) => i.id), ["b"]);
  assert.equal(out.shelves[0].boxes[0].count, 1);
  assert.deepEqual(out.shelves[0].inserts.map((i: { id: string }) => i.id), ["a", "c"]);
  assert.equal(out.shelves[0].inserts[0].boxId, null);
  const joined = applyPending("/api/cellar", cellar(), [putIn("c", "b2")]);
  assert.deepEqual(joined.shelves[0].inserts, []);
  assert.deepEqual(joined.shelves[0].boxes[1].inserts.map((i: { id: string; boxId: string }) => [i.id, i.boxId]), [["c", "b2"]]);
  assert.equal(joined.shelves[0].boxes[1].count, 1);
  const flipped = applyPending("/api/cellar", cellar(), [lend("c", false), lend("a", false)]);
  assert.equal(flipped.shelves[0].inserts[0].available, false);
  assert.equal(flipped.shelves[0].boxes[0].inserts[0].status, "paused");
});

test("offline pure: records apply in order, so a take out then a put in ends in the box", () => {
  const out = applyPending("/api/cellar", cellar(), [takeOut("a"), putIn("a", "b2")]);
  assert.deepEqual(out.shelves[0].inserts.map((i: { id: string }) => i.id), ["c"]);
  assert.deepEqual(out.shelves[0].boxes[1].inserts.map((i: { id: string }) => i.id), ["a"]);
  assert.deepEqual(out.shelves[0].boxes[0].inserts.map((i: { id: string }) => i.id), ["b"]);
});

test("offline pure: an item page takes the box and the lend switch, and other paths stay as they are", () => {
  const data = { item: ins("a", { boxId: "b1" }), history: [] };
  assert.equal(applyPending("/api/items/a", data, [takeOut("a")]).item.boxId, null);
  assert.equal(applyPending("/api/items/a", data, [lend("a", false)]).item.available, false);
  assert.equal(applyPending("/api/items/a", data, [takeOut("zzz")]).item.boxId, "b1");
  const lentItem = { item: ins("a", { status: "lent" }) };
  assert.equal(applyPending("/api/items/a", lentItem, [lend("a", true)]).item.status, "lent");
  const other = { chats: [] };
  assert.equal(applyPending("/api/chats", other, [takeOut("a")]), other);
  assert.equal(applyPending("/api/cellar", cellar(), []).shelves.length, 2);
});

test("offline pure: outcome maps statuses and nextDelay backs off to a minute", () => {
  for (const s of [200, 201, 204]) assert.equal(outcome(s), "done", String(s));
  for (const s of [400, 403, 404, 409, 422]) assert.equal(outcome(s), "conflict", String(s));
  for (const s of [0, 401, 429, 500, 503]) assert.equal(outcome(s), "retry", String(s));
  assert.deepEqual([0, 1, 2, 3, 9].map(nextDelay), [5000, 5000, 15000, 60000, 60000]);
});

test("offline pure: moveBody carries the box it is in now and a small snapshot, and it stays queueable", () => {
  const item = { ...ins("a", { boxId: "b1", hasPhoto: true, photoIds: ["p1"], photoVersion: 3, lendable: true }), secret: "x" };
  const body = moveBody(item, null);
  assert.deepEqual(Object.keys(body.item).sort(), ["available", "hasPhoto", "id", "lendable", "name", "photoIds", "photoVersion", "status"]);
  assert.equal(body.expectBoxId, "b1");
  assert.equal(moveBody(ins("c"), "b2").expectBoxId, null, "loose means null");
  assert.equal(moveBody(item, null, "b9").expectBoxId, "b9");
  assert.equal(isQueueable("PUT", "/api/items/a/box", body), true);
});
