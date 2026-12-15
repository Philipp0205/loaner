import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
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
  return { token: made.token, ctx, page: await ctx.newPage() };
}

const app = (hash: string) => `${loaner.baseUrl}/app${hash}`;
const headings = (page: Page) => page.getByRole("heading", { name: "Inside the box" }).count();

/** A box with one insert, shown on its page. */
async function boxPage(name: string, extra: Record<string, unknown> = {}) {
  const who = await person(name);
  const box = (await call("POST", "/api/boxes", who.token, { name: "Camping box", color: "green", ...extra })).box;
  await call("POST", "/api/items", who.token, { name: "Tent", boxId: box.id });
  await who.page.goto(app(`#/box/${box.id}`));
  await who.page.locator("[data-slot]", { hasText: "Tent" }).waitFor();
  return { ...who, box };
}

/** Taps the crate front on its left column: not the lid band, not the label. */
async function tapBody(page: Page) {
  const size = await page.locator("[data-crate]").boundingBox();
  assert.ok(size);
  await page.locator("[data-crate]").click({ position: { x: size.width * 0.07, y: size.height * 0.6 } });
}

test("Box tap: a tap on the crate body opens the box, and Inside the box shows once", { timeout: 120_000 }, async () => {
  const { ctx, page } = await boxPage("Ana");
  assert.equal(await headings(page), 1, "closed: one heading, below the box");
  await tapBody(page);
  await page.locator(".box-hero [data-inside]").waitFor();
  assert.equal(await page.locator("[data-crate]").count(), 0, "the crate front is gone");
  assert.equal(await headings(page), 1, "open: one heading");
  await page.reload();
  await page.locator("[data-slot]", { hasText: "Tent" }).waitFor();
  assert.equal(await headings(page), 1, "after a reload: one heading");
  await ctx.close();
});

test("Box tap: the label still edits the label and does not open the lid", { timeout: 120_000 }, async () => {
  const { ctx, page } = await boxPage("Ben");
  await page.locator("[data-box-title-edit]").click();
  await page.locator("input[data-box-name]").waitFor();
  assert.equal(await page.locator("[data-crate]").count(), 1, "the lid stayed shut");
  await page.locator("input[data-box-name]").fill("Garden box");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { level: 1, name: "Garden box" }).waitFor();
  assert.equal(await page.locator("[data-crate]").count(), 1);
  await ctx.close();
});

test("Box tap: the lid button still works", { timeout: 120_000 }, async () => {
  const { ctx, page } = await boxPage("Cy");
  await page.locator("button[data-lid]").click();
  await page.locator(".box-hero [data-inside]").waitFor();
  await ctx.close();
});

test("Box tap: a borrower has no lid and a tap does nothing", { timeout: 120_000 }, async () => {
  const owner = await person("Dora");
  const { group } = await call("POST", "/api/groups", owner.token, { name: "Flat" });
  const box = (await call("POST", "/api/boxes", owner.token, { name: "Shared", lendable: true, groupIds: [group.id] })).box;
  const guest = await person("Eli");
  await call("POST", `/api/invites/${group.inviteCode}/join`, guest.token);
  await guest.page.goto(app(`#/box/${box.id}`));
  await guest.page.locator("[data-crate]").waitFor();
  assert.equal(await guest.page.locator("button[data-lid]").count(), 0);
  await guest.page.locator("[data-crate]").click({ position: { x: 20, y: 100 } });
  await guest.page.waitForTimeout(700);
  assert.equal(await guest.page.locator("[data-crate]").count(), 1);
  await owner.ctx.close();
  await guest.ctx.close();
});

test("Box tap: create a transparent box, then toggle it on the box page", { timeout: 120_000 }, async () => {
  const { page, ctx } = await person("Fay");
  await page.goto(app("#/mine"));
  const shelf = page.locator("section.cellar-shelf").first();
  await shelf.getByRole("button", { name: "New box" }).click();
  await shelf.locator("[data-box-name]").fill("Clear one");
  await shelf.getByLabel("Transparent box").check();
  await shelf.getByRole("button", { name: "Create box" }).click();
  await page.getByRole("heading", { level: 1, name: "Clear one" }).waitFor();
  assert.equal(await page.locator(".box-hero [data-crate][data-transparent]").count(), 1);
  const toggle = page.locator("[data-transparent-toggle]");
  assert.equal(await toggle.isChecked(), true);
  await toggle.uncheck();
  await page.locator(".box-hero [data-crate]:not([data-transparent])").waitFor();
  assert.equal(await page.locator("[data-transparent-toggle]").isChecked(), false);
  await page.locator("[data-transparent-toggle]").check();
  await page.locator(".box-hero [data-crate][data-transparent]").waitFor();
  const stored = await call("GET", `/api/boxes/${page.url().split("/box/")[1]}`, (await page.evaluate(() => localStorage.getItem("loaner_token"))) as string);
  assert.equal(stored.box.transparent, true);
  await ctx.close();
});
