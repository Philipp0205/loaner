import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

async function itemPage(token: string, id: string): Promise<{ ctx: Awaited<ReturnType<typeof loaner.phone>>; page: Page }> {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/item/${id}`);
  await page.getByRole("heading", { level: 1, name: "Tent" }).waitFor();
  return { ctx, page };
}

/** An owner with a box, a group member, and a lendable loose Tent. */
async function seed(prefix: string) {
  const owner = await call("POST", "/api/auth/start", null, { name: `${prefix}Ana`, email: `${prefix}ana@example.com` });
  const guest = await call("POST", "/api/auth/start", null, { name: `${prefix}Ben`, email: `${prefix}ben@example.com` });
  const { group } = await call("POST", "/api/groups", owner.token, { name: "Friends" });
  dropExamples(loaner.db);
  await call("POST", `/api/invites/${group.inviteCode}/join`, guest.token);
  const { box } = await call("POST", "/api/boxes", owner.token, { name: "Camping", lendable: true, groupIds: [group.id] });
  const { item } = await call("POST", "/api/items", owner.token, { name: "Tent", lendable: true, groupIds: [group.id] });
  return { owner, guest, box, item };
}

const formVisible = (page: Page) => page.locator("#request-form").isVisible();

test("item page, owner: read only by default, no inputs and no Box dropdown", { timeout: 120_000 }, async () => {
  const s = await seed("a");
  const { ctx, page } = await itemPage(s.owner.token, s.item.id);
  assert.equal(await page.locator("[data-insert-label] h1").innerText(), "Tent");
  assert.match(await page.locator(".host").innerText(), /Lent by you/);
  assert.equal(await page.locator("#item-page-box").isVisible(), false, "no Box dropdown");
  assert.equal(await page.locator("[data-item-edit]").isVisible(), false, "Edit panel closed");
  assert.equal(await page.locator(".detail input:visible, .detail select:visible").count(), 0, "no visible inputs");
  assert.equal(await page.locator(".bar button").count(), 1, "one action in the bar");
  assert.equal(await page.locator(".bar").getByRole("button", { name: "Edit", exact: true }).count(), 1);
  await ctx.close();
});

test("item page, owner: Edit opens the Box dropdown, a change saves, Done goes back to read only", { timeout: 120_000 }, async () => {
  const s = await seed("b");
  const { ctx, page } = await itemPage(s.owner.token, s.item.id);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator("#item-page-box").selectOption(s.box.id);
  await page.getByText("Box changed").waitFor();
  assert.equal((await call("GET", `/api/boxes/${s.box.id}`, s.owner.token)).box.inserts.length, 1, "saved on the server");
  await page.locator("[data-edit-done]").click();
  await page.locator("[data-item-edit]").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#item-page-box").isVisible(), false, "read only again");
  await ctx.close();
});

test("item page, borrower: read only with one primary Borrow button and no form", { timeout: 120_000 }, async () => {
  const s = await seed("c");
  const { ctx, page } = await itemPage(s.guest.token, s.item.id);
  assert.match(await page.locator(".host").innerText(), /Owned by cAna/);
  assert.equal(await formVisible(page), false, "no request form yet");
  assert.equal(await page.locator(".bar button").count(), 1);
  assert.equal(await page.locator(".bar button.primary", { hasText: "Borrow" }).count(), 1);
  assert.equal(await page.locator("#req-from").isVisible(), false);
  await ctx.close();
});

test("item page, borrower: Borrow reveals dates and message, and Send request sends it", { timeout: 120_000 }, async () => {
  const s = await seed("d");
  const { ctx, page } = await itemPage(s.guest.token, s.item.id);
  await page.getByRole("button", { name: "Borrow", exact: true }).click();
  await page.locator("#req-from").waitFor();
  await page.locator("#req-until").waitFor();
  await page.locator("#req-message").fill("For Saturday");
  await page.getByRole("button", { name: "Send request" }).click();
  await page.getByText("Your requests").waitFor();
  const sent = (await call("GET", "/api/requests?role=outgoing", s.guest.token)).requests;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].item.id, s.item.id);
  assert.equal(await formVisible(page), false, "back to read only after sending");
  await ctx.close();
});
