import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { showInside } from "./show-inside.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();
const day = (plus: number) => new Date(Date.now() + plus * 86_400_000).toISOString().slice(0, 10);

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

async function phoneFor(token: string, hash: string): Promise<{ ctx: Awaited<ReturnType<typeof loaner.phone>>; page: Page }> {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/box/${hash}`);
  return { ctx, page };
}

/** An owner, a group member and a lendable box with Tent and Mats. */
async function seed(prefix: string) {
  const owner = await call("POST", "/api/auth/start", null, { name: `${prefix}Ana`, email: `${prefix}ana@example.com` });
  const guest = await call("POST", "/api/auth/start", null, { name: `${prefix}Ben`, email: `${prefix}ben@example.com` });
  const { group } = await call("POST", "/api/groups", owner.token, { name: "Friends" });
  dropExamples(loaner.db);
  await call("POST", `/api/invites/${group.inviteCode}/join`, guest.token);
  const { box } = await call("POST", "/api/boxes", owner.token, { name: "Camping", lendable: true, groupIds: [group.id] });
  const items = [];
  for (const name of ["Tent", "Mats"]) {
    const { item } = await call("POST", "/api/items", owner.token, { name, lendable: true, groupIds: [group.id] });
    await call("PUT", `/api/items/${item.id}/box`, owner.token, { boxId: box.id });
    items.push(item);
  }
  return { owner, guest, box, items };
}

test("in hand, owner: no Take out buttons or filters, Put back keeps the insert in the box, Details opens the item", { timeout: 120_000 }, async () => {
  const s = await seed("o");
  const { ctx, page } = await phoneFor(s.owner.token, s.box.id);
  await showInside(page);
  assert.equal(await page.locator("[data-take-out]").count(), 0, "no per-insert Take out");
  assert.equal(await page.locator("[data-box-filter]").count(), 0, "no filters while nothing is lent out");
  assert.equal(await page.getByRole("heading", { name: "Inside the box" }).count(), 0);

  await page.locator(`[data-slot-photo="${s.items[0].id}"]`).click();
  const sheet = page.locator("[data-in-hand]");
  await sheet.waitFor();
  assert.match(await sheet.innerText(), /Tent/);
  await sheet.locator("[data-in-hand-details]").waitFor();
  await sheet.locator("[data-in-hand-put-back]").click();
  await sheet.waitFor({ state: "detached" });
  assert.equal(await page.locator(`[data-slot="${s.items[0].id}"]`).count(), 1, "still in the box on screen");
  const stored = (await call("GET", `/api/boxes/${s.box.id}`, s.owner.token)).box;
  assert.equal(stored.inserts.length, 2, "still in the box on the server");

  await page.locator(`[data-slot-photo="${s.items[0].id}"]`).click();
  await page.locator("[data-in-hand-details]").click();
  await page.waitForFunction((id) => location.hash === `#/item/${id}`, s.items[0].id);
  await ctx.close();
});

test("in hand, borrower: no per-insert Borrow, Borrow whole box in the bar, Borrow opens the dates step", { timeout: 120_000 }, async () => {
  const s = await seed("b");
  const { ctx, page } = await phoneFor(s.guest.token, s.box.id);
  await page.locator("[data-borrow-box]").waitFor({ state: "detached" });
  await showInside(page);
  await page.locator("[data-borrow-box]").waitFor();
  assert.equal(await page.locator("[data-slot-borrow], [data-slot-ask]").count(), 0, "no per-insert buttons");

  await page.locator(`[data-slot-photo="${s.items[0].id}"]`).click();
  const sheet = page.locator("[data-in-hand]");
  await sheet.locator("[data-in-hand-ask]").waitFor();
  await sheet.locator("[data-in-hand-borrow]").click();
  await sheet.locator("#hand-from").waitFor();
  await sheet.locator("#hand-message").fill("For Saturday");
  await sheet.locator("[data-in-hand-send]").click();
  await sheet.waitFor({ state: "detached" });
  const sent = (await call("GET", "/api/requests?role=outgoing", s.guest.token)).requests;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].item.id, s.items[0].id);
  await ctx.close();
});

test("in hand, borrower: Ask opens the message thread for that insert", { timeout: 120_000 }, async () => {
  const s = await seed("a");
  const { ctx, page } = await phoneFor(s.guest.token, s.box.id);
  await showInside(page);
  await page.locator(`[data-slot-photo="${s.items[1].id}"]`).click();
  await page.locator("[data-in-hand-ask]").click();
  await page.waitForFunction((id) => location.hash === `#/item/${id}/messages`, s.items[1].id);
  await ctx.close();
});

test("in hand: the filters appear once an insert is lent out", { timeout: 120_000 }, async () => {
  const s = await seed("f");
  const { request } = await call("POST", `/api/items/${s.items[1].id}/requests`, s.guest.token, { from: day(0), until: day(3), message: "" });
  await call("POST", `/api/requests/${request.id}/approve`, s.owner.token, {});
  await call("POST", `/api/requests/${request.id}/handover`, s.owner.token, {});
  const { ctx, page } = await phoneFor(s.owner.token, s.box.id);
  await showInside(page);
  await page.locator('[data-box-filter="all"]').waitFor();
  assert.equal(await page.locator("[data-box-filter]").count(), 3);
  assert.equal(await page.locator(`[data-slot="${s.items[1].id}"][data-state="out"]`).count(), 1, "the lent insert stays a named gap");
  await ctx.close();
});
