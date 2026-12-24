import assert from "node:assert/strict";
import test from "node:test";

// Plain browser modules with no DOM at import time.
// @ts-expect-error plain browser module without types
import { actionCount, aliasFor, chatLinkGroup } from "../public/nav/pure.js";
// @ts-expect-error plain browser module without types
import { NAV_COPY } from "../public/nav/copy.js";
// @ts-expect-error plain browser module without types
import { SCAN_TAB, TABS } from "../public/nav/tabs.js";
// @ts-expect-error plain browser module without types
import { litTab, readSide, saveSide, sideForHash, sideHash, tabHash } from "../public/nav/shelf.js";

test("the tab order is Shelf, Scan, Chat, You, with Scan after the double-width Shelf tab", () => {
  assert.deepEqual(TABS, [["shelf", "Shelf"], ["scan", "Scan"], ["chat", "Chat"], ["you", "You"]]);
  assert.equal(TABS[1][0], SCAN_TAB);
});

/** A one-key stand-in for localStorage. */
const memory = (start?: string) => {
  let value = start ?? null;
  return { getItem: () => value, setItem: (_key: string, next: string) => { value = next; } };
};

test("the Shelf side: Shared by default, Mine once saved, junk and broken storage fall back to Shared", () => {
  assert.equal(readSide(memory()), "shared");
  const store = memory();
  saveSide(store, "mine");
  assert.equal(readSide(store), "mine");
  saveSide(store, "nonsense");
  assert.equal(readSide(store), "mine");
  assert.equal(readSide(memory("junk")), "shared");
  assert.equal(readSide({ getItem: () => { throw new Error("blocked"); } }), "shared");
  assert.doesNotThrow(() => saveSide({ setItem: () => { throw new Error("full"); } }, "mine"));
});

test("the Shelf routes: each side has a root, the Shelf tab opens the saved side, Mine lights Shelf", () => {
  assert.equal(sideHash("mine"), "#/mine");
  assert.equal(sideHash("shared"), "#/shelf");
  assert.equal(sideHash("x"), "#/shelf");
  assert.equal(sideForHash("#/mine"), "mine");
  assert.equal(sideForHash("#/shelf"), "shared");
  assert.equal(sideForHash("#/mine/new"), null);
  assert.equal(tabHash("shelf", memory("mine")), "#/mine");
  assert.equal(tabHash("shelf", memory()), "#/shelf");
  assert.equal(tabHash("chat", memory("mine")), "#/chat");
  assert.equal(litTab("mine"), "shelf");
  assert.equal(litTab("scan"), "scan");
  assert.equal(litTab(null), null);
});

test("old links keep working: #/browse and #/cellar are aliased, #/shelf and its sub routes are left alone", () => {
  assert.equal(aliasFor("#/browse"), "#/shelf");
  assert.equal(aliasFor("#/cellar"), "#/mine");
  for (const hash of ["#/shelf", "#/shelf/loose", "#/mine"]) assert.equal(aliasFor(hash), null, hash);
  assert.equal(NAV_COPY.back, "Back to Shared");
});

test("old routes are aliases: #/browse goes to #/shelf, #/cellar to #/mine, new routes are left alone", () => {
  assert.equal(aliasFor("#/browse"), "#/shelf");
  assert.equal(aliasFor("#/cellar"), "#/mine");
  for (const hash of ["#/shelf", "#/mine", "#/requests", "#/scan", "#/browse/x"]) assert.equal(aliasFor(hash), null, hash);
});

test("a chat link names its group, and nothing else counts as one", () => {
  assert.equal(chatLinkGroup("#/group/abc123/chat"), "abc123");
  assert.equal(chatLinkGroup("#/group/abc123/chat/"), "abc123");
  for (const hash of ["#/chat", "#/group/abc123", "#/group/abc123/chat/x", "#/group//chat", ""]) assert.equal(chatLinkGroup(hash), null, hash);
});

test("the Requests count is pending plus approved, and ignores lent, returned, declined and cancelled", () => {
  const list = ["pending", "pending", "approved", "lent", "returned", "declined", "cancelled"].map((status) => ({ status }));
  assert.equal(actionCount(list), 3);
  assert.equal(actionCount([]), 0);
});

test("nav copy has no em dash", () => {
  for (const value of Object.values(NAV_COPY)) assert.ok(!String(typeof value === "function" ? value(2) : value).includes("\u2014"));
});
