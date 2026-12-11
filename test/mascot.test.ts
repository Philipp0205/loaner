import assert from "node:assert/strict";
import test from "node:test";

// The kit script is a plain script that only touches window.AppKit when it loads, so node can run it with a stub window.
(globalThis as any).window = {};
await import(new URL("../public/kit-staging/mascot/ak-mascot.js", import.meta.url).href);
const pure = (globalThis as any).window.AppKit.mascot.pure as {
  isNight: (h: number) => boolean;
  moodFor: (o: { bubble: boolean; hour: number }) => string;
  faceFor: (m: string, blink: boolean) => { eyes: string; mouth: string; brows: boolean; tear: boolean };
  pickBubble: (e: { id: string }[], d: string[]) => { entry: { id: string }; more: number } | null;
  readDismissed: (s: any, k: string) => string[];
  addDismissed: (s: any, k: string, id: string) => string[];
};
const { buildNeeds } = await import(new URL("../public/mascot/needs.js", import.meta.url).href);

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

test("mascot: night runs from 22:00 to 6:59 local", () => {
  for (const hour of [22, 23, 0, 3, 6]) assert.equal(pure.isNight(hour), true, `${hour}`);
  for (const hour of [7, 12, 21]) assert.equal(pure.isNight(hour), false, `${hour}`);
});

test("mascot: excited with a bubble, sleepy at night with nothing open, else happy", () => {
  assert.equal(pure.moodFor({ bubble: true, hour: 23 }), "excited");
  assert.equal(pure.moodFor({ bubble: false, hour: 23 }), "sleepy");
  assert.equal(pure.moodFor({ bubble: false, hour: 12 }), "happy");
});

test("mascot: faces per mood, and a blink closes open and big eyes", () => {
  assert.deepEqual(pure.faceFor("happy", false), { eyes: "open", mouth: "smile", brows: false, tear: false });
  assert.equal(pure.faceFor("excited", false).eyes, "big");
  assert.equal(pure.faceFor("excited", true).eyes, "closed");
  assert.deepEqual(pure.faceFor("sad", false), { eyes: "open", mouth: "sad", brows: true, tear: true });
  assert.equal(pure.faceFor("sleepy", true).eyes, "closed");
});

test("mascot: the first entry is said and the rest are counted as more", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(pure.pickBubble(list, []), { entry: { id: "a" }, more: 2 });
  assert.deepEqual(pure.pickBubble(list, ["a"]), { entry: { id: "b" }, more: 1 });
  assert.deepEqual(pure.pickBubble(list, ["a", "b", "c"]), null);
  assert.equal(pure.pickBubble([], []), null);
});

test("mascot: dismissed ids are remembered per id, repeated ids are not doubled, junk is ignored", () => {
  const s = memory();
  assert.deepEqual(pure.readDismissed(s, "k"), []);
  pure.addDismissed(s, "k", "a");
  pure.addDismissed(s, "k", "b");
  assert.deepEqual(pure.addDismissed(s, "k", "a"), ["b", "a"]);
  assert.deepEqual(pure.readDismissed(s, "k"), ["b", "a"]);
  s.setItem("bad", "{not json");
  assert.deepEqual(pure.readDismissed(s, "bad"), []);
  s.setItem("obj", '{"a":1}');
  assert.deepEqual(pure.readDismissed(s, "obj"), []);
  for (let i = 0; i < 250; i += 1) pure.addDismissed(s, "k", `id${i}`);
  assert.equal(pure.readDismissed(s, "k").length, 200, "the list is capped");
});

test("mascot needs: pending requests come first, then open wanted posts from others that I have not answered", () => {
  const requests = [
    { id: "r1", status: "approved", borrower: { name: "Cy" }, item: { name: "Saw" }, box: null, from: "2026-12-19", until: "2026-12-21" },
    { id: "r2", status: "pending", borrower: { name: "Ben" }, item: { name: "Tent" }, box: null, from: "2026-12-19", until: "2026-12-21" },
    { id: "r3", status: "pending", borrower: { name: "Dee" }, item: { id: null, name: "Camping" }, box: { id: "b1", name: "Camping" }, from: "2026-12-20", until: "2026-12-20" },
  ];
  const wanted = [
    { id: "w1", mine: true, replied: false, closedAt: null, author: { name: "Ana" }, text: "a ladder" },
    { id: "w2", mine: false, replied: true, closedAt: null, author: { name: "Ben" }, text: "a drill" },
    { id: "w3", mine: false, replied: false, closedAt: 5, author: { name: "Ben" }, text: "old" },
    { id: "w4", mine: false, replied: false, closedAt: null, author: { name: "Ben" }, text: "a tile cutter" },
  ];
  const needs = buildNeeds(requests, wanted);
  assert.deepEqual(needs.map((n: any) => n.id), ["req:r2", "req:r3", "wanted:w4"]);
  assert.equal(needs[0].who, "Ben");
  assert.equal(needs[0].thing, "Tent");
  assert.equal(needs[1].thing, "Camping");
  assert.equal(needs[2].text, "a tile cutter");
  assert.deepEqual(buildNeeds([], []), []);
});
