import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { BrowserContext, CDPSession, Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openShared, shelfSide } from "./shelf-nav.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** One person in one group with `count` boxes, so the Shelf is taller than the phone. Fake data only. */
async function seed(name: string, count = 14) {
  const person = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  const { group } = await call("POST", "/api/groups", person.token, { name: "Flat 3B" });
  dropExamples(loaner.db);
  for (let i = 1; i <= count; i++) {
    await call("POST", "/api/boxes", person.token, { name: `Item ${String(i).padStart(2, "0")}`, lendable: true, groupIds: [group.id] });
  }
  return person.token as string;
}

/** A signed-in phone. `navLog` collects every value html[data-ak-nav] takes, since it only lives for one transition. */
async function signedIn(token: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await ctx.addInitScript(() => {
    (window as any).__nav = [];
    new MutationObserver(() => {
      const value = document.documentElement.getAttribute("data-ak-nav");
      if (value) (window as any).__nav.push(value);
    }).observe(document, { attributes: true, attributeFilter: ["data-ak-nav"], subtree: true });
  });
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  return { ctx, page };
}

const tab = (page: Page, name: string) => page.locator(".ak-tabbar").getByRole("button", { name });
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

test("native feel: html classes, glass tab bar, and a large title that collapses into the navbar", { timeout: 60_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Ana"));
  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await page.locator("button.crate-tile").first().waitFor();

  const html = await page.evaluate(() => ({ native: document.documentElement.classList.contains("ak-native"), noBounce: document.documentElement.classList.contains("ak-no-bounce") }));
  assert.deepEqual(html, { native: true, noBounce: true });
  assert.notEqual(await page.locator(".ak-tabbar").evaluate((el) => getComputedStyle(el).backdropFilter), "none", "the tab bar is glass");

  const title = page.getByRole("heading", { level: 1, name: "Shelf" });
  await title.waitFor();
  assert.equal(await title.getAttribute("class"), "ak-large-title");
  assert.equal(await page.locator(".ak-navbar.ak-collapsed").count(), 0, "at the top the navbar title is hidden");
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 300), "Shelf is taller than the phone");

  // 600, not 400: the group switcher row above the title pushes the title down by one row.
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.locator(".ak-navbar.ak-collapsed").waitFor();
  const bar = await page.locator(".ak-navbar").boundingBox();
  assert.ok(bar && Math.abs(bar.y) < 1, "the navbar stays pinned to the top");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => !document.querySelector(".ak-navbar.ak-collapsed"));
  await ctx.close();
});

test("lists: skeletons on a first visit, then the saved copy shows at once before the fresh fetch lands", { timeout: 60_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Bo", 4));
  let delivered = 0;
  await page.route("**/api/groups/*/shelf*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
    delivered++;
  });

  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await page.locator('[aria-busy="true"] .ak-skeleton').first().waitFor({ timeout: 1000 });
  assert.equal(await page.locator("button.crate-tile").count(), 0, "skeletons stand in for the tiles");
  assert.equal(await page.locator(".ak-skeleton").first().getAttribute("aria-hidden"), null, "the shimmer box itself is plain");
  assert.equal(await page.locator(".skel-tile").first().getAttribute("aria-hidden"), "true", "the placeholder is hidden from screen readers");
  await page.locator("button.crate-tile").first().waitFor();
  assert.equal(await page.locator("button.crate-tile").count(), 4);
  assert.equal(await page.locator('[aria-busy="true"]').count(), 0, "busy is cleared once the tiles are in");

  // Away and back: the tiles come from the saved copy while the new fetch is still out.
  await tab(page, "You").click();
  await page.getByRole("heading", { level: 1, name: "You" }).waitFor();
  const before = delivered;
  await openShared(page);
  await page.locator("button.crate-tile").first().waitFor({ timeout: 700 });
  assert.equal(delivered, before, "tiles showed before the fresh response was delivered");
  assert.equal(await page.locator("button.crate-tile").count(), 4);
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
  await ctx.close();
});

test("lists: a failed first load says so and offers Try again", { timeout: 60_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Cy", 2));
  let fail = true;
  await page.route("**/api/groups/*/shelf*", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Server hiccup" }) }) : route.continue()));
  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await page.getByRole("alert").filter({ hasText: "Server hiccup" }).waitFor();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await page.locator("button.crate-tile").first().waitFor();
  assert.equal(await page.locator("button.crate-tile").count(), 2);
  await ctx.close();
});

test("tab bar: tapping the active tab scrolls to the top, or leaves a sub screen for the tab root, and each tab keeps its scroll", { timeout: 60_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Di"));
  await page.goto(`${loaner.baseUrl}/app`);
  await page.locator("button.crate-tile").first().waitFor();

  await page.evaluate(() => window.scrollTo(0, 500));
  assert.ok((await scrollY(page)) > 400);
  await openShared(page);
  await page.waitForFunction(() => window.scrollY === 0);
  assert.ok(["", "#/shelf"].includes(new URL(page.url()).hash), "a root reselect stays at the tab root");

  // The Shelf keeps its place while another tab is open.
  await page.evaluate(() => window.scrollTo(0, 300));
  const kept = await scrollY(page);
  await tab(page, "You").click();
  await page.getByRole("heading", { level: 1, name: "You" }).waitFor();
  assert.ok((await scrollY(page)) < 50, "You starts at the top");
  await openShared(page);
  await page.locator("button.crate-tile").first().waitFor();
  await page.waitForFunction((y) => Math.abs(window.scrollY - y) < 5, kept);

  // On an item, tapping Shelf returns to the Shelf root.
  await page.locator("button.crate-tile", { hasText: "Item 03" }).click();
  await page.getByRole("heading", { level: 1, name: "Item 03" }).waitFor();
  await openShared(page);
  await shelfSide(page, "shared");
  assert.equal(new URL(page.url()).hash, "#/shelf");
  await ctx.close();
});

test("page transitions: a deeper screen pushes, going back pops, a tab switch does not slide", { timeout: 60_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Ed", 4));
  await page.goto(`${loaner.baseUrl}/app`);
  await page.locator("button.crate-tile").first().waitFor();
  const navLog = () => page.evaluate(() => [...(window as any).__nav] as string[]);
  assert.deepEqual(await navLog(), [], "the first paint does not animate");

  await tab(page, "You").click();
  await page.getByRole("heading", { level: 1, name: "You" }).waitFor();
  await openShared(page);
  await page.locator("button.crate-tile").first().waitFor();
  assert.deepEqual(await navLog(), [], "switching tabs is a plain swap");

  await page.locator("button.crate-tile", { hasText: "Item 02" }).click();
  await page.getByRole("heading", { level: 1, name: "Item 02" }).waitFor();
  assert.deepEqual(await navLog(), [], "pulling a box out flies a clone instead of sliding the page");

  await page.getByRole("button", { name: "Back" }).click();
  await shelfSide(page, "shared");
  assert.deepEqual(await navLog(), [], "putting it back does not slide either");

  await page.locator(".flying-crate").waitFor({ state: "detached" });
  await page.evaluate(() => { location.hash = "#/requests"; });
  await page.getByRole("heading", { level: 1, name: "Requests" }).waitFor();
  assert.deepEqual(await navLog(), ["push"]);

  await page.goBack();
  await shelfSide(page, "shared");
  assert.deepEqual(await navLog(), ["push", "pop"]);
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-ak-nav"));
  await ctx.close();
});

test("sheets: the What's new list scales the app behind it and still closes with Done", { timeout: 60_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Flo", 2));
  await page.goto(`${loaner.baseUrl}/app#/you`);
  await page.locator("#open-whats-new").click();
  const sheet = page.getByRole("dialog", { name: "What's new" });
  await sheet.waitFor();
  await page.waitForFunction(() => document.documentElement.classList.contains("ak-sheet-scaled"));
  assert.equal(await page.locator("#root").evaluate((el) => el.classList.contains("ak-sheet-behind")), true);
  assert.equal(await page.locator(".ak-tabbar").evaluate((el) => !document.getElementById("root")!.contains(el)), true, "the tab bar is outside the scaled root");

  // It opens full, so the Done button is on screen and reachable.
  const done = sheet.getByRole("button", { name: "Done" });
  await page.waitForFunction(() => {
    const el = [...document.querySelectorAll("button")].find((b) => b.textContent === "Done");
    return !!el && el.getBoundingClientRect().bottom <= innerHeight && !document.querySelector(".ak-sheet")!.getAnimations().length;
  });
  const box = await done.boundingBox();
  assert.ok(box && box.y + box.height <= 844, `Done is inside the viewport (${JSON.stringify(box)})`);
  await done.click();
  await sheet.waitFor({ state: "detached" });
  await page.waitForFunction(() => !document.documentElement.classList.contains("ak-sheet-scaled") && !document.getElementById("root")!.classList.contains("ak-sheet-behind"));
  await ctx.close();
});

type Proxy = { url: string; swFetches: number; swEdit: ((source: string) => string) | null; close: () => Promise<void> };

/**
 * A pass-through server in front of the app that counts sw.js requests and can serve a changed sw.js.
 * (Playwright routes do not see the browser's own update checks, so the test serves the build itself.)
 */
async function startProxy(): Promise<Proxy> {
  const proxy: Proxy = { url: "", swFetches: 0, swEdit: null, close: async () => {} };
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) if (key !== "host" && typeof value === "string") headers[key] = value;
    const upstream = await fetch(`${loaner.baseUrl}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined, redirect: "manual" });
    let body = Buffer.from(await upstream.arrayBuffer());
    if (req.url?.split("?")[0] === "/sw.js") {
      proxy.swFetches++;
      if (proxy.swEdit) body = Buffer.from(proxy.swEdit(body.toString("utf8")));
    }
    const out: Record<string, string> = {};
    upstream.headers.forEach((value, key) => { if (!["content-encoding", "content-length", "transfer-encoding"].includes(key)) out[key] = value; });
    res.writeHead(upstream.status, { ...out, "content-length": String(body.length) });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  proxy.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  proxy.close = async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); };
  return proxy;
}

const withVersion = (version: string) => (source: string) => source.replace('const VERSION = "v79"', `const VERSION = "${version}"`);

/** Opens the app through the proxy and waits until a service worker controls the page. */
async function openThroughProxy(ctx: BrowserContext, page: Page, proxy: Proxy, cacheKey: string) {
  await ctx.addInitScript(() => sessionStorage.setItem("loads", String(Number(sessionStorage.getItem("loads") || 0) + 1)));
  await page.goto(`${proxy.url}/app`);
  await page.locator("button.crate-tile").first().waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 30_000 });
  assert.deepEqual(await page.evaluate(() => caches.keys()), [cacheKey]);
}

const loads = (page: Page) => page.evaluate(() => sessionStorage.getItem("loads"));

test("a waiting new service worker is taken and the app reloads once by itself when allowed", { timeout: 90_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Gus", 2));
  const proxy = await startProxy();
  proxy.swEdit = withVersion("v79-old");
  await openThroughProxy(ctx, page, proxy, "loaner-shell-v79-old");
  assert.equal(await loads(page), "1");
  assert.equal(await page.locator("#sw-update").count(), 0, "there is no update bar any more");

  proxy.swEdit = null;
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
  await page.waitForFunction(() => sessionStorage.getItem("loads") === "2", undefined, { timeout: 30_000 });
  await page.locator("button.crate-tile").first().waitFor();
  await page.waitForFunction(async () => (await caches.keys()).join() === "loaner-shell-v79", undefined, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  assert.equal(await loads(page), "2", "exactly one reload");
  await ctx.close();
  await proxy.close();
});

const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 195, y }] });

/** A real pull down from the top of the page, lifted past the threshold. */
async function pullDown(cdp: CDPSession) {
  await touch(cdp, "touchStart", 200);
  for (let step = 1; step <= 8; step++) await touch(cdp, "touchMove", 200 + (200 * step) / 8);
  await touch(cdp, "touchEnd");
}

test("pull to refresh checks for a new build: sw.js is fetched again, and a changed one reloads the page once", { timeout: 120_000 }, async () => {
  const { ctx, page } = await signedIn(await seed("Hal", 2));
  const proxy = await startProxy();
  await openThroughProxy(ctx, page, proxy, "loaner-shell-v79");
  const cdp = await ctx.newCDPSession(page);

  // Nothing changed: the pull fetches sw.js, finds the same build and does not reload.
  await page.waitForTimeout(500);
  const before = proxy.swFetches;
  await pullDown(cdp);
  await page.waitForFunction(() => !document.querySelector(".ak-ptr-loading") && !document.querySelector(".ak-ptr-pulling"));
  assert.ok(proxy.swFetches > before, "the pull fetched sw.js again");
  await page.waitForTimeout(1500);
  assert.equal(await loads(page), "1", "the same build does not reload");

  // A changed sw.js is served: the next pull installs it and reloads once.
  proxy.swEdit = withVersion("v79-new");
  await pullDown(cdp);
  await page.waitForFunction(() => sessionStorage.getItem("loads") === "2", undefined, { timeout: 30_000 });
  await page.locator("button.crate-tile").first().waitFor();
  await page.waitForFunction(async () => (await caches.keys()).join() === "loaner-shell-v79-new", undefined, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  assert.equal(await loads(page), "2", "exactly one reload");
  await ctx.close();
  await proxy.close();
});
