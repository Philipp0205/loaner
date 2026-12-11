import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { crateList, looseBox, looseSlot } from "../public/boxes/pure.js";
// @ts-expect-error plain browser module without types
import { BOXES_COPY } from "../public/boxes/copy.js";

const NAME = BOXES_COPY.looseBox;
const insert = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, ...extra });

test("loose box: no loose inserts gives no virtual box", () => {
  assert.equal(looseBox([], NAME), null);
  assert.deepEqual(crateList([{ id: "b1" }], [], NAME), [{ id: "b1" }]);
  assert.deepEqual(crateList([], [], NAME), []);
});

test("loose box: it is gray, counts the inserts, has no id and is marked virtual", () => {
  const box = looseBox([insert("a"), insert("b"), insert("c")], NAME);
  assert.equal(box.virtual, true);
  assert.equal(box.name, "Loose stuff");
  assert.equal(box.color, "gray");
  assert.equal(box.count, 3);
  assert.equal(box.inserts.length, 3);
  assert.equal(box.mine, false);
  assert.ok(!("id" in box), "a virtual box never has a box id");
  assert.equal(looseBox([insert("a")], NAME, true).mine, true);
});

test("loose box: it comes after the real boxes, and the real boxes keep their order", () => {
  const list = crateList([{ id: "b1" }, { id: "b2" }], [insert("a")], NAME);
  assert.equal(list.length, 3);
  assert.deepEqual(list.slice(0, 2), [{ id: "b1" }, { id: "b2" }]);
  assert.equal(list[2].virtual, true);
  assert.equal(list.filter((box: { virtual?: boolean }) => box.virtual).length, 1);
});

test("loose box: a loose insert with no real boxes is the only crate", () => {
  const list = crateList([], [insert("a")], NAME);
  assert.equal(list.length, 1);
  assert.equal(list[0].virtual, true);
});

test("loose box: each Cellar shelf gets its own virtual box from its own loose inserts", () => {
  const shelves = [
    { id: "s1", boxes: [{ id: "b1" }], inserts: [insert("a"), insert("b")] },
    { id: "s2", boxes: [], inserts: [] },
    { id: "s3", boxes: [], inserts: [insert("c")] },
  ];
  const lists = shelves.map((s) => crateList(s.boxes, s.inserts, NAME, true));
  assert.deepEqual(lists.map((l: unknown[]) => l.length), [2, 0, 1]);
  assert.equal(lists[0][1].count, 2);
  assert.equal(lists[2][0].count, 1);
  assert.ok(lists[0][1].mine);
});

test("loose box: a lent insert becomes an out slot, a free one stays in", () => {
  const lent = looseSlot(insert("a", { status: "lent", lent: { to: { name: "Jonas" }, until: "2026-12-20" } }));
  assert.deepEqual(lent.slot, { state: "out", to: { name: "Jonas" } });
  assert.equal(looseSlot(insert("b", { status: "available" })).slot, undefined);
});
