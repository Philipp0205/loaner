import assert from "node:assert/strict";
import test from "node:test";

// Plain browser modules with no DOM at import time.
// @ts-expect-error plain browser module without types
import { actionCount, aliasFor, chatLinkGroup } from "../public/nav/pure.js";
// @ts-expect-error plain browser module without types
import { NAV_COPY } from "../public/nav/copy.js";
// @ts-expect-error plain browser module without types
import { SCAN_TAB, TABS } from "../public/nav/tabs.js";

test("the tab order is Shared, Cellar, Scan, Chat, You, with route ids kept and Scan in the middle", () => {
  assert.deepEqual(TABS, [["shelf", "Shared"], ["mine", "Cellar"], ["scan", "Scan"], ["chat", "Chat"], ["you", "You"]]);
  assert.equal(TABS[Math.floor(TABS.length / 2)][0], SCAN_TAB);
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
