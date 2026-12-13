import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { canReload, inModal, onChatScreen } from "../public/refresh/pure.js";

test("canReload: false while typing, on the camera and item forms, and in a chat with text in the composer", () => {
  const ok = { typing: false, hash: "#/shelf", composerText: undefined };
  assert.equal(canReload(ok), true);
  assert.equal(canReload({ ...ok, typing: true }), false);
  for (const hash of ["#/mine/new", "#/mine/new/type", "#/mine/edit/abc", "#/scan"]) {
    assert.equal(canReload({ ...ok, hash }), false, hash);
  }
  assert.equal(canReload({ ...ok, hash: "#/chat", composerText: "hi" }), false);
  assert.equal(canReload({ ...ok, hash: "#/group/g1/chat", composerText: "hi" }), false);
  assert.equal(canReload({ ...ok, hash: "#/chat", composerText: "  " }), true, "blank text is no draft");
  assert.equal(canReload({ ...ok, hash: "#/chat", composerText: "" }), true);
  assert.equal(canReload({ ...ok, hash: "#/shelf", composerText: "left over" }), true, "a composer off screen is not a draft");
});

const within = (...selectors: string[]) => ({ closest: (selector: string) => (selectors.includes(selector) ? {} : null) });
const root = (open: boolean) => ({ classList: { contains: (name: string) => open && name === "ak-sheet-open" } });

test("onChatScreen: true on the Chat tab and a group chat link, false on Shelf and other screens", () => {
  assert.equal(onChatScreen("#/group/abc123/chat"), true);
  assert.equal(onChatScreen("#/group/abc123/chat/"), true);
  assert.equal(onChatScreen("#/chat"), true);
  for (const hash of ["#/browse", "#/requests", "#/you", "#/group/abc123", "#/group/abc123/chat/x", ""]) {
    assert.equal(onChatScreen(hash), false, hash);
  }
});

test("inModal still sees sheets and the photo viewer, and does not treat chat as modal", () => {
  assert.equal(inModal(within(".pv"), root(false)), true);
  assert.equal(inModal(within(), root(true)), true);
  assert.equal(inModal(within(".chat-screen"), root(false)), false);
});
