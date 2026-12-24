import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { openMine, openShared, shelfSide } from "./shelf-nav.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** Someone in a group, signed in on a 390 px phone at /app#route. Fake data only. */
async function open(name: string, route: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const token = (await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` })).token as string;
  await call("POST", "/api/groups", token, { name: "Flat 3B" });
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => { if (!localStorage.getItem("loaner_token")) localStorage.setItem("loaner_token", t); }, token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app${route}`);
  await page.locator("nav.ak-tabbar").waitFor();
  return { ctx, page };
}

const bar = (page: Page) => page.locator(".ak-tabbar");
const hash = (page: Page) => new URL(page.url()).hash;
const sideButton = (page: Page, name: string) => page.locator("[data-side-switch]").getByRole("button", { name });

test("the bar is Shelf, Scan, Chat, You, and Scan is only current on the Scan route", { timeout: 90_000 }, async () => {
  const { ctx, page } = await open("Barbara", "#/shelf");
  await shelfSide(page, "shared");
  assert.deepEqual((await bar(page).locator("button").allInnerTexts()).map((text) => text.trim()), ["Shelf", "Scan", "Chat", "You"]);
  assert.equal(await bar(page).locator("[aria-current]").count(), 1);
  assert.equal(await bar(page).getByRole("button", { name: "Shelf" }).getAttribute("aria-current"), "page");
  assert.equal(await bar(page).getByRole("button", { name: "Scan" }).getAttribute("aria-current"), null);

  await openMine(page);
  assert.equal(await bar(page).getByRole("button", { name: "Shelf" }).getAttribute("aria-current"), "page", "Mine lights the Shelf tab");
  assert.equal(await bar(page).getByRole("button", { name: "Scan" }).getAttribute("aria-current"), null);

  await bar(page).getByRole("button", { name: "Scan" }).click();
  await page.locator("[data-scan-page]").waitFor();
  assert.equal(await bar(page).getByRole("button", { name: "Scan" }).getAttribute("aria-current"), "page");
  assert.equal(await bar(page).getByRole("button", { name: "Shelf" }).getAttribute("aria-current"), null);

  await bar(page).getByRole("button", { name: "Chat" }).click();
  await page.getByRole("heading", { level: 1, name: "Chat" }).waitFor();
  assert.equal(await bar(page).getByRole("button", { name: "Scan" }).getAttribute("aria-current"), null);
  await ctx.close();
});

test("the Mine / Shared switch flips the view and the header controls", { timeout: 90_000 }, async () => {
  const { ctx, page } = await open("Simone", "#/shelf");
  await shelfSide(page, "shared");
  await page.getByRole("heading", { level: 1, name: "Shelf" }).waitFor();
  assert.equal(await page.locator("[data-needs-menu]").count(), 1, "Shared has Requests and wanted");
  assert.equal(await page.locator("[data-add]").count(), 0, "Shared has no +");
  assert.equal(await page.locator("[data-alerts-bell]").count(), 1);
  assert.equal(await page.locator("#group-switch").count(), 1);

  await sideButton(page, "Mine").click();
  await shelfSide(page, "mine");
  assert.equal(hash(page), "#/mine");
  await page.locator("[data-add]").waitFor();
  assert.equal(await page.locator("[data-needs-menu]").count(), 0, "Mine has no Requests and wanted");
  assert.equal(await page.locator("[data-alerts-bell]").count(), 1);
  assert.equal(await page.locator("section.cellar-shelf").count(), 1, "Mine shows my shelf");

  await sideButton(page, "Shared").click();
  await shelfSide(page, "shared");
  assert.equal(hash(page), "#/shelf");
  await page.locator("[data-needs-menu]").waitFor();
  assert.equal(await page.locator("[data-add]").count(), 0);
  await ctx.close();
});

test("the chosen side is remembered across reloads and when coming back from another tab", { timeout: 90_000 }, async () => {
  const { ctx, page } = await open("Rhea", "#/shelf");
  await openMine(page);
  assert.equal(await page.evaluate(() => localStorage.getItem("loaner-shelf-side")), "mine");

  await page.reload();
  await shelfSide(page, "mine");

  await bar(page).getByRole("button", { name: "Chat" }).click();
  await page.getByRole("heading", { level: 1, name: "Chat" }).waitFor();
  await bar(page).getByRole("button", { name: "Shelf" }).click();
  await shelfSide(page, "mine");
  assert.equal(hash(page), "#/mine");

  await sideButton(page, "Shared").click();
  await shelfSide(page, "shared");
  await bar(page).getByRole("button", { name: "You" }).click();
  await page.getByRole("heading", { level: 1, name: "You" }).waitFor();
  await bar(page).getByRole("button", { name: "Shelf" }).click();
  await shelfSide(page, "shared");
  assert.equal(hash(page), "#/shelf");

  await openMine(page);
  await page.goto(`${loaner.baseUrl}/app`);
  await shelfSide(page, "mine");
  await openShared(page);
  await page.goto(`${loaner.baseUrl}/app`);
  await shelfSide(page, "shared");
  await ctx.close();
});

test("#/mine opens Shelf on Mine and #/browse and #/shelf open it on Shared", { timeout: 90_000 }, async () => {
  const { ctx, page } = await open("Dara", "#/mine");
  await shelfSide(page, "mine");
  assert.equal(await bar(page).getByRole("button", { name: "Shelf" }).getAttribute("aria-current"), "page");

  await page.goto(`${loaner.baseUrl}/app#/browse`);
  await shelfSide(page, "shared");
  assert.equal(hash(page), "#/shelf");

  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await shelfSide(page, "mine");
  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await shelfSide(page, "shared");

  await page.goto(`${loaner.baseUrl}/app#/cellar`);
  await shelfSide(page, "mine");
  assert.equal(hash(page), "#/mine");
  await ctx.close();
});
