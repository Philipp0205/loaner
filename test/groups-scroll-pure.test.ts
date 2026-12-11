import assert from "node:assert/strict";
import test from "node:test";
// Plain browser modules with no DOM at import time.
// @ts-expect-error plain browser module without types
import { focusAfter, hasMenu, menuItems, otherUnread } from "../public/groups/pure.js";
// @ts-expect-error plain browser module without types
import { SWITCHER_COPY } from "../public/groups/copy.js";
// @ts-expect-error plain browser module without types
import { makeEntryId, navKind } from "../public/scroll/pure.js";

test("switcher: only two or more groups get a menu", () => {
  assert.equal(hasMenu([]), false);
  assert.equal(hasMenu([{ id: "a" }]), false);
  assert.equal(hasMenu([{ id: "a" }, { id: "b" }]), true);
  assert.equal(hasMenu(undefined), false);
});

test("switcher: rows keep the group order, mark the current one, and take unread from the newer chat poll", () => {
  const groups = [{ id: "a", name: "Flat", unreadChat: 2 }, { id: "b", name: "Club", unreadChat: 0 }];
  assert.deepEqual(menuItems(groups, [], "b"), [
    { id: "a", name: "Flat", current: false, unread: true },
    { id: "b", name: "Club", current: true, unread: false },
  ]);
  const polled = menuItems(groups, [{ id: "a", unreadChat: 0 }, { id: "b", unreadChat: 3 }], "a");
  assert.deepEqual(polled.map((row: { unread: boolean }) => row.unread), [false, true]);
  assert.deepEqual(menuItems(groups, undefined, "a").map((row: { unread: boolean }) => row.unread), [true, false]);
});

test("switcher: the button dot shows only for unread chat in another group", () => {
  assert.equal(otherUnread([{ current: true, unread: true }, { current: false, unread: false }]), false);
  assert.equal(otherUnread([{ current: true, unread: false }, { current: false, unread: true }]), true);
  assert.equal(otherUnread([]), false);
});

test("switcher: arrow keys wrap, Home and End jump, other keys stay put, an empty menu gives -1", () => {
  assert.equal(focusAfter("ArrowDown", 0, 3), 1);
  assert.equal(focusAfter("ArrowDown", 2, 3), 0);
  assert.equal(focusAfter("ArrowUp", 0, 3), 2);
  assert.equal(focusAfter("Home", 2, 3), 0);
  assert.equal(focusAfter("End", 0, 3), 2);
  assert.equal(focusAfter("a", 1, 3), 1);
  assert.equal(focusAfter("ArrowDown", 0, 0), -1);
});

test("switcher copy has no em dash", () => {
  for (const value of Object.values(SWITCHER_COPY)) assert.ok(!String(typeof value === "function" ? value("Flat") : value).includes("\u2014"));
});

test("scroll: a tab tap is a tab, a new entry a push, the same entry a redraw, another known entry a traversal", () => {
  assert.equal(navKind({ tapped: true, entryId: "x", lastId: "y" }), "tab");
  assert.equal(navKind({ tapped: false, entryId: null, lastId: "y" }), "push");
  assert.equal(navKind({ tapped: false, entryId: "y", lastId: "y" }), "same");
  assert.equal(navKind({ tapped: false, entryId: "x", lastId: "y" }), "traversal");
  assert.equal(navKind({ tapped: false, entryId: "x", lastId: null }), "traversal");
});

test("scroll: entry ids differ for the same time", () => {
  assert.notEqual(makeEntryId(1000, 1), makeEntryId(1000, 2));
});
