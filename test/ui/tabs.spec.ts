import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openShared, openMine, shelfSide } from "./shelf-nav.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

const person = async (name: string) =>
  (await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` })).token as string;

/** A signed-in phone (390 px) at /app#route, in the given colour scheme. */
async function open(token: string, route: string, colorScheme: "light" | "dark" = "light"): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await loaner.phone({ colorScheme });
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app${route}`);
  await page.locator("nav.ak-tabbar").waitFor();
  return { ctx, page };
}

const tab = (page: Page, name: string) => page.locator(".ak-tabbar").getByRole("button", { name, exact: false });
const h1 = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** An owner in a group with one item, and a friend who asked to borrow it. Fake data only. */
async function seed(prefix: string) {
  const owner = await person(`${prefix}Owner`);
  const friend = await person(`${prefix}Friend`);
  const { group } = await call("POST", "/api/groups", owner, { name: "Flat 3B" });
  await call("POST", `/api/invites/${group.inviteCode}/join`, friend);
  const { item } = await call("POST", "/api/items", owner, { name: "Cordless drill", note: "", donation: null, groupIds: [group.id], lendable: true });
  const { today } = await call("GET", "/api/me", friend);
  await call("POST", `/api/items/${item.id}/requests`, friend, { from: today, until: today, message: "For a shelf" });
  return { owner, friend };
}

test("the tab bar is Shelf, Scan, Chat, You, and Scan is a raised button that is only accent while it is open", { timeout: 90_000 }, async () => {
  const { owner } = await seed("Bar");
  const { ctx, page } = await open(owner, "#/shelf");

  const labels = await page.locator(".ak-tabbar button").allInnerTexts();
  assert.deepEqual(labels.map((text) => text.replace(/\d+/g, "").trim()), ["Shelf", "Scan", "Chat", "You"]);

  const icons = await page.locator(".ak-tabbar .ak-tab-icon").evaluateAll((els) => els.map((el) => ({ top: el.getBoundingClientRect().top, height: el.getBoundingClientRect().height })));
  assert.equal(icons.length, 4);
  const others = icons.filter((_, i) => i !== 1);
  assert.ok(icons[1].height >= 54 && icons[1].height <= 58, `the Scan button is about 56 px (${icons[1].height})`);
  assert.ok(others.every((o) => icons[1].top < o.top - 8), "the Scan button sits higher than the other tab icons");

  const scanLook = () => page.evaluate(() => {
    const probe = document.createElement("i");
    probe.style.background = "var(--ak-accent)";
    document.body.append(probe);
    const accent = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const icon = document.querySelector('.ak-tab[data-tab="scan"] .ak-tab-icon') as HTMLElement;
    const label = document.querySelector('.ak-tab[data-tab="scan"] .ak-tab-label') as HTMLElement;
    return { accent, back: getComputedStyle(icon).backgroundColor, radius: getComputedStyle(icon).borderTopLeftRadius, labelColor: getComputedStyle(label).color };
  });
  const resting = await scanLook();
  assert.notEqual(resting.back, resting.accent, "the Scan button is not accent while Scan is closed");
  assert.equal(resting.radius, "50%", "round");
  const bounds = await page.locator(".ak-tabbar .ak-tab").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => r.left + r.width / 2));
  assert.ok(Math.abs(bounds[1] - 195) < 2, `Scan sits in the middle of the bar (${bounds[1]})`);

  await tab(page, "Scan").click();
  await page.locator("[data-scan-page]").waitFor();
  const active = await scanLook();
  assert.equal(active.back, active.accent, "the Scan button uses the accent background while Scan is open");
  assert.notEqual(active.labelColor, active.back, "the label is not drawn in the button colour on itself");
  assert.equal(await page.locator(".ak-tabbar .ak-badge").count(), 0, "no badge without unread chat");
  await ctx.close();
});

test("#/browse is an alias that redirects to #/shelf", { timeout: 60_000 }, async () => {
  const { owner } = await seed("Alias");
  const { ctx, page } = await open(owner, "#/browse");
  await h1(page, "Shelf").waitFor();
  assert.equal(new URL(page.url()).hash, "#/shelf");
  assert.equal(await tab(page, "Shelf").getAttribute("aria-current"), "page");
  await ctx.close();
});

test("the menu button counts what needs my action, opens Requests, and Back returns to the Shelf", { timeout: 90_000 }, async () => {
  const { owner, friend } = await seed("Req");

  const mine = await open(owner, "#/shelf");
  const badge = mine.page.locator("[data-needs-count]");
  await badge.waitFor();
  assert.equal((await badge.textContent())?.trim(), "1", "one pending request on my item");
  assert.equal(await mine.page.locator(".ak-tabbar [data-tab=requests]").count(), 0, "no Requests tab");

  await mine.page.locator("[data-needs-menu]").click();
  await mine.page.locator("[data-needs-row='requests']").click();
  await h1(mine.page, "Requests").waitFor();
  assert.equal(new URL(mine.page.url()).hash, "#/requests");
  assert.equal(await tab(mine.page, "Shelf").getAttribute("aria-current"), "page", "the Shelf tab stays highlighted");
  await mine.page.locator("article.card", { hasText: "wants Cordless drill" }).waitFor();

  await mine.page.locator("#requests-back").click();
  await h1(mine.page, "Shelf").waitFor();
  assert.equal(new URL(mine.page.url()).hash, "#/shelf");
  await mine.ctx.close();

  // The friend asked, so nothing waits on them: the button has no count.
  const theirs = await open(friend, "#/shelf");
  await theirs.page.locator("[data-needs-menu]").waitFor();
  await theirs.page.waitForTimeout(500);
  assert.equal(await theirs.page.locator("[data-needs-count]").isVisible(), false, "no count for the borrower");
  await theirs.ctx.close();
});

test("an approved request still counts until it is handed over", { timeout: 90_000 }, async () => {
  const { owner } = await seed("Appr");
  const { requests } = await call("GET", "/api/requests", owner);
  await call("POST", `/api/requests/${requests[0].id}/approve`, owner, { reply: "" });
  const { ctx, page } = await open(owner, "#/shelf");
  const badge = page.locator("[data-needs-count]");
  await badge.waitFor();
  assert.equal((await badge.textContent())?.trim(), "1");
  await call("POST", `/api/requests/${requests[0].id}/handover`, owner);
  await openMine(page);
  await shelfSide(page, "mine");
  await openShared(page);
  await page.locator("[data-needs-menu]").waitFor();
  await page.waitForFunction(() => document.querySelector("[data-needs-count]")?.hasAttribute("hidden") === true);
  await ctx.close();
});

test("the Scan tab opens the scan screen with the typed-code form", { timeout: 60_000 }, async () => {
  const { owner } = await seed("Scan");
  const { ctx, page } = await open(owner, "#/shelf");
  await tab(page, "Scan").click();
  await page.locator("[data-scan-page]").waitFor();
  assert.equal(new URL(page.url()).hash, "#/scan");
  assert.ok(await page.locator("[data-scan-form]").isVisible(), "the typed-code form is shown");
  assert.equal(await tab(page, "Scan").getAttribute("aria-current"), "page");
  assert.equal(await page.locator("[data-scan-button]").count(), 0, "no scan shortcut in a header");
  await ctx.close();
});

for (const scheme of ["light", "dark"] as const) {
  test(`switching tabs works in ${scheme} mode at 390 px with no horizontal scroll`, { timeout: 90_000 }, async () => {
    const { owner } = await seed(`Sw${scheme}`);
    const { ctx, page } = await open(owner, "#/shelf", scheme);
    assert.equal(await page.evaluate(() => innerWidth), 390);
    for (const [name, heading] of [["Shelf", "Shelf"], ["Scan", "Scan"], ["Chat", "Chat"], ["You", "You"]] as const) {
      await tab(page, name).click();
      await h1(page, heading).waitFor();
      assert.equal(await tab(page, name).getAttribute("aria-current"), "page", `${name} is highlighted`);
      assert.equal(await noSideScroll(page), 0, `no horizontal scroll on ${name}`);
    }
    await openMine(page);
    assert.equal(await noSideScroll(page), 0, "no horizontal scroll on Mine");
    await openShared(page);
    await page.locator("[data-needs-menu]").click();
    await page.locator("[data-needs-row='requests']").click();
    await h1(page, "Requests").waitFor();
    assert.equal(await noSideScroll(page), 0, "no horizontal scroll on Requests");
    await ctx.close();
  });
}
