import assert from "node:assert/strict";
import test from "node:test";

const { badgeText, bubbleChoice, menuRows, needsCounts } = await import(new URL("../public/needs/pure.js", import.meta.url).href);

const request = (id: string, status: string) => ({ id, status, borrower: { name: "Ben" }, item: { name: "Tent" }, box: null, from: "2026-12-19", until: "2026-12-21" });
const post = (id: string, over: object = {}) => ({ id, mine: false, replied: false, closedAt: null, author: { name: "Ben" }, text: "a ladder", ...over });

test("needs menu: counts pending and approved requests plus open wanted posts from others", () => {
  const requests = [request("r1", "pending"), request("r2", "approved"), request("r3", "declined"), request("r4", "lent")];
  const wanted = [post("w1"), post("w2", { mine: true }), post("w3", { replied: true }), post("w4", { closedAt: 5 })];
  assert.deepEqual(needsCounts(requests, wanted), { requests: 2, wanted: 1, total: 3 });
  assert.deepEqual(needsCounts([], []), { requests: 0, wanted: 0, total: 0 });
  assert.deepEqual(needsCounts(undefined, undefined), { requests: 0, wanted: 0, total: 0 });
});

test("needs menu: two rows, Requests then Wanted, each with its count and screen", () => {
  assert.deepEqual(menuRows({ requests: 2, wanted: 1, total: 3 }), [
    { key: "requests", count: 2, hash: "#/requests" },
    { key: "wanted", count: 1, hash: "#/wanted" },
  ]);
});

test("needs menu: the badge text caps at 99+", () => {
  assert.equal(badgeText(2), "2");
  assert.equal(badgeText(99), "99");
  assert.equal(badgeText(100), "99+");
});

test("needs menu: the bubble says the first undismissed need and counts the wanted posts", () => {
  const needs = [
    { id: "req:r1", kind: "request" },
    { id: "wanted:w1", kind: "wanted" },
    { id: "wanted:w2", kind: "wanted" },
  ];
  assert.deepEqual(bubbleChoice(needs, []), { entry: needs[0], wantedCount: 2 });
  assert.deepEqual(bubbleChoice(needs, ["req:r1"]), { entry: needs[1], wantedCount: 2 });
  assert.deepEqual(bubbleChoice(needs, ["req:r1", "wanted:w1"]), { entry: needs[2], wantedCount: 1 });
  assert.equal(bubbleChoice(needs, needs.map((n) => n.id)), null);
  assert.equal(bubbleChoice([], []), null);
});
