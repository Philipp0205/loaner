import assert from "node:assert/strict";
import test from "node:test";
import {
  CHAT_ROOM_REACTIONS, QUOTE_MAX, checkDelete, checkEdit, checkReact, isAllowedReaction, planReaction, quoteOf, snippetOf, summarizeReactions,
} from "../src/kit-staging/chat-room/rules.js";

test("rules: the seven quick reactions are the only ones allowed", () => {
  assert.deepEqual([...CHAT_ROOM_REACTIONS], ["👍", "❤️", "😂", "😮", "😢", "🔥", "😍"]);
  for (const emoji of CHAT_ROOM_REACTIONS) assert.equal(isAllowedReaction(emoji), true, emoji);
  for (const bad of ["📌", "", "x", "👍👍", 5, null, undefined, "❤"]) assert.equal(isAllowedReaction(bad), false, String(bad));
});

test("rules: a reaction request adds, removes, flips, and never undoes itself", () => {
  assert.equal(planReaction(false, undefined), "add", "no state asked: flip off to on");
  assert.equal(planReaction(true, undefined), "remove", "no state asked: flip on to off");
  assert.equal(planReaction(false, true), "add");
  assert.equal(planReaction(true, true), "none", "a retried add does nothing");
  assert.equal(planReaction(true, false), "remove");
  assert.equal(planReaction(false, false), "none", "a retried remove does nothing");
  assert.equal(planReaction(true, "yes"), "remove", "a non-boolean is ignored, so it flips");
});

test("rules: reactions are counted per emoji in quick order, with mine flagged", () => {
  const rows = [
    { userId: "b", emoji: "🔥" },
    { userId: "a", emoji: "👍" },
    { userId: "b", emoji: "👍" },
    { userId: "a", emoji: "🎉" },
  ];
  assert.deepEqual(summarizeReactions(rows, "a"), [
    { emoji: "👍", count: 2, mine: true },
    { emoji: "🔥", count: 1, mine: false },
    { emoji: "🎉", count: 1, mine: true },
  ]);
  assert.deepEqual(summarizeReactions([], "a"), []);
});

test("rules: a snippet is one line and a cut one ends in three dots", () => {
  assert.equal(snippetOf("  hello \n  there\t you "), "hello there you");
  assert.equal(snippetOf("x".repeat(QUOTE_MAX)), "x".repeat(QUOTE_MAX));
  const cut = snippetOf("y".repeat(QUOTE_MAX + 50));
  assert.equal([...cut].length, QUOTE_MAX);
  assert.ok(cut.endsWith("..."));
});

test("rules: a quote shows the original, and a deleted or missing original shows nothing of it", () => {
  const original = { id: "m1", userId: "u1", name: "Ann", body: "Who has a drill?\nI need it", deleted: false };
  assert.deepEqual(quoteOf(original, "m1"), { id: "m1", userId: "u1", name: "Ann", snippet: "Who has a drill? I need it", deleted: false });
  assert.deepEqual(quoteOf({ ...original, deleted: true }, "m1"), { id: "m1", userId: "", name: "", snippet: "", deleted: true });
  assert.deepEqual(quoteOf(undefined, "m9"), { id: "m9", userId: "", name: "", snippet: "", deleted: true });
});

test("rules: only the author edits, not after delete, and the text is cleaned like a new message", () => {
  const mine = { userId: "u1", deleted: false };
  assert.deepEqual(checkEdit(mine, "u1", "  new text\r\n"), { ok: true, text: "new text" });
  assert.deepEqual(checkEdit(mine, "u2", "x"), { ok: false, status: 403, reason: "only the author can change a message" });
  assert.deepEqual(checkEdit({ ...mine, deleted: true }, "u1", "x"), { ok: false, status: 404, reason: "message not found" });
  assert.deepEqual(checkEdit(undefined, "u1", "x"), { ok: false, status: 404, reason: "message not found" });
  assert.deepEqual(checkEdit(mine, "u1", "   "), { ok: false, status: 400, reason: "empty" });
  assert.deepEqual(checkEdit(mine, "u1", 5), { ok: false, status: 400, reason: "empty" });
  assert.deepEqual(checkEdit(mine, "u1", "x".repeat(1001)), { ok: false, status: 400, reason: "too_long" });
});

test("rules: only the author deletes, and a deleted message cannot be deleted or reacted to again", () => {
  const mine = { userId: "u1", deleted: false };
  assert.deepEqual(checkDelete(mine, "u1"), { ok: true });
  assert.equal((checkDelete(mine, "u2") as { status: number }).status, 403);
  assert.equal((checkDelete({ ...mine, deleted: true }, "u1") as { status: number }).status, 404);
  assert.deepEqual(checkReact(mine, "👍"), { ok: true });
  assert.equal((checkReact(mine, "📌") as { status: number }).status, 400);
  assert.equal((checkReact({ ...mine, deleted: true }, "👍") as { status: number }).status, 404);
  assert.equal((checkReact(undefined, "👍") as { status: number }).status, 404);
});
