import assert from "node:assert/strict";
import test from "node:test";

// Plain browser module with no DOM at import time.
// @ts-expect-error plain browser module without types
import { boxParent, itemParent } from "../public/nav/parent.js";

test("an item goes back to its box, else the Cellar for the owner and the loose box for a borrower", () => {
  assert.equal(itemParent({ boxId: "b1", mine: true }), "#/box/b1");
  assert.equal(itemParent({ boxId: "b1", mine: false }), "#/box/b1");
  assert.equal(itemParent({ boxId: null, mine: true }), "#/mine");
  assert.equal(itemParent({ boxId: null, mine: false }), "#/shelf/loose");
  assert.equal(itemParent({ mine: false }), "#/shelf/loose");
});

test("a box goes back to the Cellar for the owner and the Shelf for everyone else", () => {
  assert.equal(boxParent({ mine: true }), "#/mine");
  assert.equal(boxParent({ mine: false }), "#/shelf");
});
