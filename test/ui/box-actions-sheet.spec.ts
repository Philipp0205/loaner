import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { boxMenu } from "./box-menu.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

async function person(name: string): Promise<{ token: string; ctx: BrowserContext; page: Page }> {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  return { token: made.token, ctx, page };
}

const app = (hash: string) => `${loaner.baseUrl}/app${hash}`;

/** An owner with a box that holds one insert, plus a loose insert, on the closed box page. */
async function ownerBox(name: string) {
  const owner = await person(name);
  const box = (await call("POST", "/api/boxes", owner.token, { name: "Camping", color: "green" })).box;
  await call("POST", "/api/items", owner.token, { name: "Tent", boxId: box.id });
  await call("POST", "/api/items", owner.token, { name: "Spare lamp" });
  await owner.page.goto(app(`#/box/${box.id}`));
  await owner.page.getByRole("heading", { level: 1, name: "Camping" }).waitFor();
  return { ...owner, box };
}

test("Box actions: a closed box shows only the box and a ... button, and the sheet lists every action", { timeout: 120_000 }, async () => {
  const { page, ctx } = await ownerBox("Ola");
  await page.locator("[data-box-more]").waitFor();
  const text = await page.locator("main").innerText();
  assert.equal(await page.locator("[data-box-edit], [data-box-add], [data-box-delete], [data-box-label], [data-box-history], [data-lid-hint], .box-form").count(), 0, "no inline form or actions");
  assert.ok(!/Tap the box or its lid|EUROBOX|Loan history|Delete box|Add item|loose inserts/i.test(text), `no hint or repeated labels: ${text}`);
  assert.equal(await page.locator("[data-bar]").count(), 0, "no borrow bar");

  await page.locator("[data-box-more]").click();
  assert.deepEqual(await page.locator("[data-menu]").evaluateAll((els) => els.map((el) => el.textContent)), ["Edit box", "Add item", "Put an insert in", "QR label", "Loan history", "Delete box"]);
  await ctx.close();
});

test("Box actions: Edit box saves color, size, look, emoji and sharing, and it persists", { timeout: 120_000 }, async () => {
  const { page, ctx, box, token } = await ownerBox("Eva");
  const { group } = await call("POST", "/api/groups", token, { name: "Flat" });
  await page.reload();
  await boxMenu(page, "edit");
  await page.getByRole("radio", { name: "Red" }).check();
  await page.locator("[data-size-length='40x30']").check({ force: true });
  await page.locator("[data-size-option]").first().check({ force: true });
  await page.locator("#box-page-transparent").check();
  await page.locator("[data-emoji-input]").fill("\u{1F9F0}");
  await page.locator("#box-page-lendable").check();
  await page.locator(`[data-group="${group.id}"]`).check();
  await page.locator("[data-save-box]").click();
  await page.locator("[data-box-color='red']").waitFor();
  await page.locator("[data-lend-tag='lendable']").waitFor();
  await page.reload();
  await page.locator("[data-box-color='red']").waitFor();
  const saved = (await call("GET", `/api/boxes/${box.id}`, token)).box;
  assert.deepEqual([saved.color, saved.transparent, saved.emoji, saved.lendable, saved.groupIds], ["red", true, "\u{1F9F0}", true, [group.id]]);
  assert.match(saved.size, /^40x30/, "the size changed");
  await ctx.close();
});

test("Box actions: Add item, Put an insert in, QR label and Loan history work from the sheet", { timeout: 120_000 }, async () => {
  const { page, ctx, box, token } = await ownerBox("Ana");
  await boxMenu(page, "add");
  await page.locator("#item-name").waitFor();
  assert.equal(await page.locator("#item-box").inputValue(), box.id, "the box is preselected");

  await page.goto(app(`#/box/${box.id}`));
  await boxMenu(page, "put-in");
  await page.locator("#put-in-select").selectOption({ label: "Spare lamp" });
  await page.locator("[data-put-in]").click();
  await page.locator("[data-box-count]", { hasText: "2 inserts, 2 in the box" }).waitFor();

  await boxMenu(page, "qr");
  await page.locator("[data-label-sheet] .label-qr svg").waitFor();
  await page.goto(app(`#/box/${box.id}`));

  await boxMenu(page, "history");
  await page.locator("[data-box-history-empty]").waitFor();
  assert.equal((await call("GET", `/api/boxes/${box.id}`, token)).box.inserts.length, 2);
  await ctx.close();
});

test("Box actions: Delete box asks first and leaves the inserts loose", { timeout: 120_000 }, async () => {
  const { page, ctx, box, token } = await ownerBox("Dan");
  let message = "";
  page.once("dialog", (dialog) => { message = dialog.message(); });
  await boxMenu(page, "delete");
  await page.waitForFunction(() => !location.hash.startsWith("#/box/"));
  assert.match(message, /Delete the box Camping\? The inserts stay/);
  const res = await fetch(`${loaner.baseUrl}/api/boxes/${box.id}`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.status, 404, "the box is gone");
  await ctx.close();
});

test("Box actions: a borrower has no Borrow whole box bar on the closed box, and gets it once the box is open", { timeout: 120_000 }, async () => {
  const alice = await person("Alice");
  const bob = await person("Bob");
  const { group } = await call("POST", "/api/groups", alice.token, { name: "Flat 3B" });
  dropExamples(loaner.db);
  await call("POST", `/api/invites/${group.inviteCode}/join`, bob.token);
  const box = (await call("POST", "/api/boxes", alice.token, { name: "Raclette", lendable: true, groupIds: [group.id] })).box;
  await call("POST", "/api/items", alice.token, { name: "Grill", boxId: box.id, lendable: true, groupIds: [group.id] });

  await bob.page.goto(app(`#/box/${box.id}`));
  await bob.page.getByRole("heading", { level: 1, name: "Raclette" }).waitFor();
  await bob.page.locator("button[data-lid]").waitFor();
  assert.equal(await bob.page.locator("[data-bar], [data-borrow-box]").count(), 0, "no borrow bar while closed");

  await bob.page.locator("button[data-lid]").click();
  await bob.page.locator(".box-hero [data-inside]").waitFor();
  await bob.page.getByRole("button", { name: "Borrow whole box" }).waitFor();
  await alice.ctx.close();
  await bob.ctx.close();
});
