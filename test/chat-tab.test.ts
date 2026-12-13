import assert from "node:assert/strict";
import test from "node:test";

// The tab and bell wiring is plain JS with no DOM at import time, so node loads it directly.
const load = async <T>(path: string) => (await import(new URL(`../public/${path}`, import.meta.url).href)) as T;
const { TABS, tabBadges } = await load<{ TABS: string[][]; tabBadges: (n: number) => Record<string, number> }>("nav/tabs.js");
const { totalUnread, chatHash } = await load<any>("chat/pure.js");
const { closeTarget } = await load<{ closeTarget: (r: string | null, n: number) => { back: boolean; hash?: string } }>("alerts/return.js");
const { bellLabel, ALERTS_COPY } = await load<any>("alerts/copy.js");
const { CHAT_COPY, ROOM_COPY } = await load<any>("chat/copy.js");

test("tabs: Cellar, Shared, Scan, Chat, You, with no Alerts and no Requests tab", () => {
  assert.deepEqual(TABS.map(([id]) => id), ["mine", "shelf", "scan", "chat", "you"]);
  assert.deepEqual(TABS.map(([, label]) => label), ["Cellar", "Shared", "Scan", "Chat", "You"]);
});

test("badges: the bar carries the Chat count only, never alerts", () => {
  assert.deepEqual(tabBadges(3), { chat: 3 });
  assert.deepEqual(tabBadges(0), { chat: 0 });
  assert.deepEqual(tabBadges(-2), { chat: 0 });
  assert.ok(!("alerts" in tabBadges(5)));
});

test("badges: the Chat total is the sum of unreadChat, and tolerates missing data", () => {
  assert.equal(totalUnread([{ unreadChat: 2 }, { unreadChat: 3 }, { unreadChat: 0 }]), 5);
  assert.equal(totalUnread([{ id: "g" }]), 0);
  assert.equal(totalUnread(undefined), 0);
});

test("chat links: the hash of a group chat", () => {
  assert.equal(chatHash("g1"), "#/group/g1/chat");
});

test("alerts Back: step back in history when the bell pushed it, else go to the tab or the Cellar", () => {
  assert.deepEqual(closeTarget("#/requests", 3), { back: true });
  assert.deepEqual(closeTarget("#/requests", 1), { back: false, hash: "#/requests" });
  assert.deepEqual(closeTarget(null, 4), { back: false, hash: "#/mine" });
});

test("bell: the label carries the unread count, and the copy has no em dash", () => {
  assert.equal(bellLabel(0), "Alerts");
  assert.equal(bellLabel(4), "Alerts, 4 unread");
  for (const text of [...Object.values(ALERTS_COPY), ...Object.values(CHAT_COPY), ...Object.values(ROOM_COPY)] as string[]) assert.ok(!text.includes("\u2014"), text);
});
