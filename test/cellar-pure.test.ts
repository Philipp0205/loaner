import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { canDeleteShelf, lendFields, lendState, moveId, startShelf } from "../public/cellar/pure.js";

test("cellar pure: moveId moves one place and clamps at the ends", () => {
  assert.deepEqual(moveId(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
  assert.deepEqual(moveId(["a", "b", "c"], "b", 1), ["a", "c", "b"]);
  assert.deepEqual(moveId(["a", "b", "c"], "a", -1), ["a", "b", "c"]);
  assert.deepEqual(moveId(["a", "b", "c"], "c", 1), ["a", "b", "c"]);
  assert.deepEqual(moveId(["a", "b"], "zzz", 1), ["a", "b"]);
});

test("cellar pure: a shelf can be deleted only when empty and not the last", () => {
  const empty = { id: "a", inserts: [] as unknown[] };
  const full = { id: "b", inserts: [{}] };
  assert.equal(canDeleteShelf(empty, [empty, full]), true);
  assert.equal(canDeleteShelf(full, [empty, full]), false);
  assert.equal(canDeleteShelf(empty, [empty]), false);
});

test("cellar pure: lend state, lend fields and the starting shelf", () => {
  assert.equal(lendState({ lendable: true }), "lendable");
  assert.equal(lendState({ lendable: false }), "private");
  assert.deepEqual(lendFields(1, new Set(["g1"])), { lendable: true, groupIds: ["g1"] });
  assert.deepEqual(lendFields(false, []), { lendable: false, groupIds: [] });
  const shelves = [{ id: "s1" }, { id: "s2" }];
  assert.equal(startShelf(shelves, { shelfId: "s2" }), "s2");
  assert.equal(startShelf(shelves, null), "s1");
  assert.equal(startShelf(shelves, { shelfId: "gone" }), "s1");
  assert.equal(startShelf([], null), "");
});
