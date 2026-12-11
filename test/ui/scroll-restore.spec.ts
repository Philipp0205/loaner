import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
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

/** Someone with one group and 24 lendable boxes, so the Shelf and the Cellar both scroll. */
async function seed(name: string) {
  const token = (await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` })).token as string;
  const group = (await call("POST", "/api/groups", token, { name: "Flat 3B" })).group;
  for (let i = 1; i <= 24; i++) {
    await call("POST", "/api/boxes", token, { name: `Box ${String(i).padStart(2, "0")}`, groupIds: [group.id], lendable: true });
  }
  return token;
}

async function signedIn(token: string, route: string) {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app${route}`);
  await page.locator("nav.ak-tabbar").waitFor();
  return { ctx, page };
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const nearTop = (page: Page) => page.waitForFunction(() => window.scrollY < 2);

/** Waits for the Shelf or Cellar to be back at `y`, then checks it, within 4 px. */
async function assertBackAt(page: Page, y: number, label: string) {
  await page.waitForFunction((want) => Math.abs(window.scrollY - want) <= 4, y, { timeout: 10_000 });
  const now = await scrollY(page);
  assert.ok(Math.abs(now - y) <= 4, `${label}: back at ${now}, was ${y}`);
}

/** Scrolls down, opens a box without moving the page, and returns the scroll position at the moment it opened. */
async function scrollAndOpen(page: Page, target: number, opener: (page: Page) => Promise<number>) {
  await page.evaluate((y) => window.scrollTo(0, y), target);
  const before = await opener(page);
  assert.ok(before > 300, `the page scrolled (${before})`);
  await page.locator("[data-box-page]").waitFor();
  await nearTop(page);
  return before;
}

// The scroll position is read in the same tick as the click, so a late layout shift cannot make the reading stale.
const clickAt = (el: Element) => {
  const y = window.scrollY;
  (el as HTMLElement).click();
  return y;
};
const openShelfItem = (page: Page) => page.locator("button.crate-tile[data-box]").nth(10).evaluate(clickAt);
const openCellarItem = (page: Page) => page.locator("button.crate-tile[data-box]").nth(8).evaluate(clickAt);

/** The Shelf is done loading: the crates and the Wanted list are in, so nothing above the crates moves later. */
async function shelfLoaded(page: Page) {
  await page.locator("button.crate-tile").nth(23).waitFor();
  await page.locator("[data-wanted-section] .wanted-list > *").first().waitFor();
}

const back = (page: Page) => page.locator("[data-back]").click();

test("the Shelf comes back at its scroll position after the page Back button, the browser back and a swipe-style history.back()", { timeout: 120_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Scrollshelf"), "#/shelf");
  await shelfLoaded(page);

  // 1. The Back button on the box page.
  let before = await scrollAndOpen(page, 700, openShelfItem);
  await back(page);
  await page.locator("button.crate-tile").first().waitFor();
  await assertBackAt(page, before, "Back button");

  // 2. The browser back.
  before = await scrollAndOpen(page, 1100, openShelfItem);
  await page.goBack();
  await page.locator("button.crate-tile").first().waitFor();
  await assertBackAt(page, before, "browser back");

  // 3. history.back() from script, which is what a swipe back calls.
  before = await scrollAndOpen(page, 500, openShelfItem);
  await page.evaluate(() => history.back());
  await page.locator("button.crate-tile").first().waitFor();
  await assertBackAt(page, before, "history.back()");
  await ctx.close();
});

test("the Cellar comes back at its scroll position after Back, browser back and history.back()", { timeout: 120_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Scrollcellar"), "#/mine");
  await page.locator("button.crate-tile").nth(23).waitFor();

  let before = await scrollAndOpen(page, 900, openCellarItem);
  await back(page);
  await page.locator("button.crate-tile").first().waitFor();
  await assertBackAt(page, before, "Back button");

  before = await scrollAndOpen(page, 1300, openCellarItem);
  await page.goBack();
  await page.locator("button.crate-tile").first().waitFor();
  await assertBackAt(page, before, "browser back");

  before = await scrollAndOpen(page, 600, openCellarItem);
  await page.evaluate(() => history.back());
  await page.locator("button.crate-tile").first().waitFor();
  await assertBackAt(page, before, "history.back()");
  await ctx.close();
});

test("tabs still keep their own scroll, a tab tap on the active tab scrolls to the top, and a new screen starts at the top", { timeout: 120_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Scrolltabs"), "#/shelf");
  await shelfLoaded(page);
  const tab = (name: string) => page.locator(".ak-tabbar").getByRole("button", { name });

  await page.evaluate(() => window.scrollTo(0, 800));
  const shelfY = await scrollY(page);
  await tab("Cellar").click();
  await page.locator("[data-print-labels]").waitFor(); // Cellar only: the old Shelf stays up while it loads
  await page.waitForFunction(() => window.scrollY < 4, undefined, { timeout: 10_000 });
  assert.ok((await scrollY(page)) < 4, "the Cellar starts at the top");
  await tab("Shelf").click();
  await page.locator("button.crate-tile").first().waitFor();
  await assertBackAt(page, shelfY, "Shelf tab");

  await tab("Shelf").click();
  await page.waitForFunction(() => window.scrollY < 4, undefined, { timeout: 10_000 });
  await ctx.close();
});
