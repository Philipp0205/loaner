import assert from "node:assert/strict";
import test from "node:test";

// The module is a plain script that only touches window.AppKit when it loads, so node can run it with a stub window.
(globalThis as any).window = {};
await import(new URL("../public/kit-staging/chat-room/ak-chat-room.js", import.meta.url).href);
const pure = (globalThis as any).window.AppKit.chatRoom.pure as {
  REACTIONS: string[]; COLORS: string[];
  colorFor: (id: string, ids?: string[]) => string; dayKey: (ms: number) => string; dayLabel: (ms: number, now: number) => string;
  needsDayLine: (a: any, b: any) => boolean; isGrouped: (a: any, b: any) => boolean;
  toggleReaction: (list: any[], emoji: string) => any[]; snippet: (text: string, max?: number) => string;
  swipeReady: (dx: number, dy: number) => boolean; movedTooFar: (dx: number, dy: number) => boolean;
  enterSends: (event: any, touch: boolean) => boolean;
};

const at = (iso: string) => new Date(iso).getTime();
const msg = (userId: string, iso: string) => ({ userId, createdAt: at(iso) });

test("chat room: the seven quick reactions match the server list", () => {
  assert.deepEqual(pure.REACTIONS, ["👍", "❤️", "😂", "😮", "😢", "🔥", "😍"]);
});

test("chat room: with the member ids, 3 and 12 members all get different colours", () => {
  for (const size of [3, 12]) {
    const ids = Array.from({ length: size }, (_, i) => `member-${i}`);
    assert.equal(new Set(ids.map((id) => pure.colorFor(id, ids))).size, size, `${size} members`);
  }
});

test("chat room: a colour is stable per id, comes from the palette, and different ids spread out", () => {
  assert.equal(pure.colorFor("user-1"), pure.colorFor("user-1"));
  assert.ok(pure.COLORS.includes(pure.colorFor("user-1")));
  const seen = new Set(Array.from({ length: 40 }, (_, i) => pure.colorFor(`person-${i}`)));
  assert.ok(seen.size >= 6, `${seen.size} different colours over 40 ids`);
  assert.ok(pure.COLORS.includes(pure.colorFor("")));
});

test("chat room: a day line shows for the first message and when the local date changes", () => {
  const a = msg("u1", "2026-12-10T10:00:00");
  const b = msg("u1", "2026-12-10T23:30:00");
  const c = msg("u1", "2026-12-11T00:10:00");
  assert.equal(pure.needsDayLine(null, a), true);
  assert.equal(pure.needsDayLine(a, b), false);
  assert.equal(pure.needsDayLine(b, c), true);
  assert.equal(pure.needsDayLine(a, { userId: "u1" }), false, "a message with no time gets none");
});

test("chat room: day labels say Today, Yesterday, or a short date", () => {
  const now = at("2026-12-11T12:00:00");
  assert.equal(pure.dayLabel(at("2026-12-11T01:00:00"), now), "Today");
  assert.equal(pure.dayLabel(at("2026-12-10T23:00:00"), now), "Yesterday");
  const older = pure.dayLabel(at("2026-12-01T12:00:00"), now);
  assert.notEqual(older, "Today");
  assert.notEqual(older, "Yesterday");
  assert.match(older, /1/);
});

test("chat room: messages group when the same person writes within five minutes on one day", () => {
  const a = msg("u1", "2026-12-11T10:00:00");
  assert.equal(pure.isGrouped(null, a), false);
  assert.equal(pure.isGrouped(a, msg("u1", "2026-12-11T10:04:59")), true);
  assert.equal(pure.isGrouped(a, msg("u1", "2026-12-11T10:05:01")), false, "too long a gap");
  assert.equal(pure.isGrouped(a, msg("u2", "2026-12-11T10:01:00")), false, "another person");
  assert.equal(pure.isGrouped(msg("u1", "2026-12-10T23:59:00"), msg("u1", "2026-12-11T00:01:00")), false, "a new day starts a group");
});

test("chat room: toggling a reaction flips mine, moves the count, drops a zero and keeps quick order", () => {
  const none: any[] = [];
  const one = pure.toggleReaction(none, "👍");
  assert.deepEqual(one, [{ emoji: "👍", count: 1, mine: true }]);
  assert.deepEqual(none, [], "the old list is not changed");
  assert.deepEqual(pure.toggleReaction(one, "👍"), [], "toggled off at count 1 disappears");
  const others = [{ emoji: "🔥", count: 2, mine: false }, { emoji: "👍", count: 3, mine: true }];
  assert.deepEqual(pure.toggleReaction(others, "👍"), [{ emoji: "👍", count: 2, mine: false }, { emoji: "🔥", count: 2, mine: false }].sort((x, y) => pure.REACTIONS.indexOf(x.emoji) - pure.REACTIONS.indexOf(y.emoji)));
  assert.deepEqual(pure.toggleReaction([{ emoji: "🔥", count: 2, mine: false }], "❤️").map((r) => r.emoji), ["❤️", "🔥"], "quick order, not tap order");
  assert.deepEqual(pure.toggleReaction([{ emoji: "🔥", count: 2, mine: false }], "🔥"), [{ emoji: "🔥", count: 3, mine: true }]);
});

test("chat room: a snippet is one trimmed line, cut with three dots", () => {
  assert.equal(pure.snippet("  hi\n there  "), "hi there");
  assert.equal(pure.snippet(null as unknown as string), "");
  assert.equal(pure.snippet("a".repeat(30), 10), `${"a".repeat(7)}...`);
});

test("chat room: a reply swipe is about 60 px to the right and mostly sideways", () => {
  assert.equal(pure.swipeReady(60, 0), true);
  assert.equal(pure.swipeReady(59, 0), false);
  assert.equal(pure.swipeReady(-80, 0), false, "to the left is not a reply");
  assert.equal(pure.swipeReady(80, 60), false, "more up and down than sideways");
  assert.equal(pure.swipeReady(80, 30), true);
});

test("chat room: a long press is cancelled once the finger moves more than 8 px", () => {
  assert.equal(pure.movedTooFar(3, 4), false);
  assert.equal(pure.movedTooFar(6, 6), true);
  assert.equal(pure.movedTooFar(0, 0), false);
});

test("chat room: Enter sends on desktop only, and not with Shift or while composing", () => {
  const enter = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };
  assert.equal(pure.enterSends(enter, false), true);
  assert.equal(pure.enterSends(enter, true), false, "on touch Enter is a new line");
  assert.equal(pure.enterSends({ ...enter, shiftKey: true }, false), false);
  assert.equal(pure.enterSends({ ...enter, isComposing: true }, false), false);
  assert.equal(pure.enterSends({ ...enter, keyCode: 229 }, false), false);
  assert.equal(pure.enterSends({ ...enter, key: "a" }, false), false);
});
