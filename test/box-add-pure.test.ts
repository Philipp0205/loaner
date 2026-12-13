import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { afterAddAnother, contentsSummary, insertOptions, keepInsert, newInRoute, placePlan, savedTarget } from "../public/boxes/add/pure.js";
// @ts-expect-error plain browser module without types
import { BOXES_COPY } from "../public/boxes/copy.js";

const inserts = [{ id: "a", name: "Drill bits" }, { id: "b", name: "Screws" }, { id: "c", name: "Tape" }];

test("insertOptions lists the box's inserts by name, minus the item itself, and none for an item that holds items", () => {
  assert.deepEqual(insertOptions(inserts), [{ value: "a", label: "Drill bits" }, { value: "b", label: "Screws" }, { value: "c", label: "Tape" }]);
  assert.deepEqual(insertOptions(inserts, { selfId: "b" }).map((o: { value: string }) => o.value), ["a", "c"]);
  assert.deepEqual(insertOptions(inserts, { holdsItems: true }), []);
  assert.deepEqual(insertOptions([]), []);
});

test("keepInsert keeps the wanted insert only while it is offered", () => {
  const options = insertOptions(inserts);
  assert.equal(keepInsert(options, "b"), "b");
  assert.equal(keepInsert(options, "zzz"), "");
  assert.equal(keepInsert(options, ""), "");
});

test("contentsSummary shows the first two names and how many more, or null when empty", () => {
  assert.equal(contentsSummary([]), null);
  assert.equal(contentsSummary(undefined), null);
  assert.deepEqual(contentsSummary([{ name: "Drill bits" }]), { names: ["Drill bits"], more: 0 });
  assert.deepEqual(contentsSummary(inserts), { names: ["Drill bits", "Screws"], more: 1 });
  assert.deepEqual(contentsSummary([...inserts, { name: "Glue" }, { name: "Nails" }]), { names: ["Drill bits", "Screws"], more: 3 });
});

test("the contents line reads Holds: names +more", () => {
  assert.equal(BOXES_COPY.holds(["Drill bits", "Screws"], 2), "Holds: Drill bits, Screws +2");
  assert.equal(BOXES_COPY.holds(["Drill bits"], 0), "Holds: Drill bits");
});

test("afterAddAnother clears name, note, photos and donation and keeps the rest", () => {
  const before = { name: "Saw", note: "Sharp", wantsDonation: true, amount: "2 EUR", photos: [1, 2], category: "Tools", boxId: "box", insertId: "ins", lendable: true, groupIds: ["g"] };
  assert.deepEqual(afterAddAnother(before), { name: "", note: "", wantsDonation: false, amount: "", photos: [], category: "Tools", boxId: "box", insertId: "ins", lendable: true, groupIds: ["g"] });
});

test("placePlan says keep when box and insert are unchanged, else what to PUT", () => {
  assert.deepEqual(placePlan({ boxId: "b1", insertId: null }, { boxId: "b1", insertId: "" }), { box: "keep", insertId: null, sendShelf: false });
  assert.deepEqual(placePlan({ boxId: "b1", insertId: null }, { boxId: "b1", insertId: "i1" }), { box: "b1", insertId: "i1", sendShelf: false });
  assert.deepEqual(placePlan({ boxId: "b1", insertId: "i1" }, { boxId: "b2", insertId: null }), { box: "b2", insertId: null, sendShelf: false });
  assert.deepEqual(placePlan({ boxId: "b1", insertId: "i1" }, { boxId: null, insertId: "i1" }), { box: null, insertId: null, sendShelf: true });
  assert.deepEqual(placePlan({ boxId: null, insertId: null }, { boxId: "", insertId: "" }), { box: "keep", insertId: null, sendShelf: true });
});

test("savedTarget returns to the box page for an item added in a box", () => {
  assert.equal(savedTarget("b1", "x"), "#/box/b1");
  assert.equal(savedTarget(null, "x"), "#/item/x");
});

test("newInRoute names the box and optionally the insert", () => {
  assert.equal(newInRoute("b1"), "#/mine/new/in/b1");
  assert.equal(newInRoute("b1", "i1"), "#/mine/new/in/b1/i1");
});
