import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { bellBadge, openAlerts, openWelcome, useLoaner } from "./harness.js";
import { openShelfLoose } from "./loose-nav.js";

const loaner = useLoaner();
const tab = (page: Page, name: string) => page.locator(".ak-tabbar").getByRole("button", { name, exact: false }).click();

async function call(token: string | null, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${loaner.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.ok(res.ok, `${method} ${path} -> ${res.status}`);
  return res.json();
}

test("comments and loan history on an item, for two members", { timeout: 150_000 }, async () => {
  const errors: string[] = [];
  const watch = (page: Page, who: string) => {
    page.on("pageerror", (error) => errors.push(`${who}: ${error}`));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(`${who} console: ${msg.text()}`); });
  };
  const aliceCtx = await loaner.phone();
  const bobCtx = await loaner.phone();
  const alice = await aliceCtx.newPage();
  const bob = await bobCtx.newPage();
  watch(alice, "alice");
  watch(bob, "bob");

  // Alice makes a group and an item. Bob joins by the invite link.
  await openWelcome(alice, loaner.baseUrl);
  await alice.locator("#name").fill("Alice");
  await alice.locator("#email").fill("alice@example.com");
  await alice.getByRole("button", { name: "Get started" }).click();
  await alice.locator(".ak-tabbar").getByRole("button", { name: "Shared" }).click();
  await alice.getByRole("heading", { name: "No groups yet" }).waitFor();
  await alice.locator("#group-name").fill("Flat 3B");
  await alice.getByRole("button", { name: "Create group" }).click();
  await alice.locator("#group-switch").waitFor();
  const groupId = (await alice.locator("#group-switch").getAttribute("data-group-id"))!;
  const aliceToken = await alice.evaluate(() => localStorage.getItem("loaner_token"));
  const itemId = (await call(aliceToken, "POST", "/api/items", { name: "Cordless drill", groupIds: [groupId], lendable: true })).item.id;
  await tab(alice, "You");
  const invite = (await alice.locator(".invite-link").innerText()).trim();
  await bob.goto(invite);
  await bob.locator("#name").fill("Bob");
  await bob.locator("#email").fill("bob@example.com");
  await bob.getByRole("button", { name: "Join Flat 3B" }).click();
  await bob.locator("nav.ak-tabbar").waitFor();
  const bobToken = await bob.evaluate(() => localStorage.getItem("loaner_token"));

  // Bob opens the item: no comments and no history yet.
  await openShelfLoose(bob);
  await bob.locator("button.tile", { hasText: "Cordless drill" }).click();
  await bob.getByRole("heading", { level: 1, name: "Cordless drill" }).waitFor();
  await bob.locator("[data-comments-empty]").waitFor();
  await bob.locator("[data-history-empty]").waitFor();
  await bob.getByText("Oldest first.").waitFor();

  // An empty post is refused, then a real one shows up.
  await bob.locator("#comment-post").click();
  await bob.getByText("Write a comment first.").waitFor();
  await bob.locator("#comment-text").fill("Does it come with a case? <b>hi</b>");
  await bob.locator("#comment-post").click();
  const mine = bob.locator("[data-comment]", { hasText: "Does it come with a case?" });
  await mine.waitFor();
  assert.equal(await bob.locator("[data-comment] b").count(), 0, "HTML stays text");
  assert.equal(await bob.locator("[data-comments-empty]").count(), 0);
  assert.equal(await bob.locator("#comment-text").inputValue(), "");

  // Alice gets an alert that names Bob and the item but not the comment, and it opens the item.
  await alice.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await bellBadge(alice).waitFor();
  await openAlerts(alice);
  const note = alice.locator("article.card.unread", { hasText: "New comment" });
  await note.getByText("Bob left a comment on Cordless drill.").waitFor();
  assert.equal(await note.getByText("case").count(), 0, "the alert has no comment text");
  await note.getByRole("button", { name: "Open" }).click();
  await alice.getByRole("heading", { level: 1, name: "Cordless drill" }).waitFor();
  await alice.locator("[data-comment]", { hasText: "Does it come with a case?" }).waitFor();
  assert.equal(await alice.locator("[data-comment] button", { hasText: "Delete" }).count(), 0, "no delete on someone else's comment");

  // Alice replies (no alert for herself), then Bob deletes his own comment.
  await alice.locator("#comment-text").fill("Yes, a hard case.");
  await alice.locator("#comment-post").click();
  await alice.locator("[data-comment]", { hasText: "Yes, a hard case." }).waitFor();
  assert.equal(await alice.locator("[data-comment]").count(), 2);
  await mine.getByRole("button", { name: "Delete your comment" }).click();
  await mine.waitFor({ state: "detached" });
  assert.equal(await bob.locator("[data-comment]").count(), 1, "only Alice's reply is left");
  await bob.locator("[data-comment]", { hasText: "Yes, a hard case." }).waitFor();

  // A loan: request, approve, hand over. History shows for both, with the open loan.
  const today = new Date().toISOString().slice(0, 10);
  const asked = await call(bobToken, "POST", `/api/items/${itemId}/requests`, { from: today, until: today, message: "Shelves" });
  await call(aliceToken, "POST", `/api/requests/${asked.request.id}/approve`, {});
  await call(aliceToken, "POST", `/api/requests/${asked.request.id}/handover`, {});
  for (const page of [alice, bob]) {
    await page.goto(`${loaner.baseUrl}/#/item/${itemId}`);
    await page.reload();
    await page.locator("[data-history] li", { hasText: "Bob" }).waitFor();
    assert.match(await page.locator("[data-history] li").innerText(), /On loan since /);
  }

  // Returned: the same entry now says returned, for both.
  await call(aliceToken, "POST", `/api/requests/${asked.request.id}/return`, {});
  for (const page of [alice, bob]) {
    await page.reload();
    await page.locator("[data-history] li", { hasText: "Returned" }).waitFor();
    const fit = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    assert.equal(fit.scroll, fit.client, "no horizontal scroll");
  }

  assert.deepEqual(errors, []);
  await aliceCtx.close();
  await bobCtx.close();
});
