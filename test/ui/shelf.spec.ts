import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { solidPng } from "./png.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openShelfLoose } from "./loose-nav.js";

const SHOTS = path.resolve("test/ui/screenshots/shelf");
const loaner = useLoaner();
const SIZES = [{ width: 390, height: 844 }, { width: 360, height: 780 }];

async function call(method: string, url: string, token: string | null, body?: unknown, raw?: Buffer): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (raw) headers["content-type"] = "image/png";
  else if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** Lena lists a drill (EUR 5, photo) and a tent that is lent to Sophie. Max is the borrower. */
async function seed() {
  const lena = await call("POST", "/api/auth/start", null, { name: "Lena", email: "lena@example.com" });
  const sophie = await call("POST", "/api/auth/start", null, { name: "Sophie", email: "sophie@example.com" });
  const max = await call("POST", "/api/auth/start", null, { name: "Max", email: "max@example.com" });
  const { group } = await call("POST", "/api/groups", lena.token, { name: "WG Lissabon" });
  for (const p of [sophie, max]) await call("POST", `/api/invites/${group.inviteCode}/join`, p.token);
  const drill = (await call("POST", "/api/items", lena.token, { name: "Cordless drill", note: "Akku haelt ca. 30 Min.", donation: 5, groupIds: [group.id], lendable: true })).item;
  const tent = (await call("POST", "/api/items", lena.token, { name: "2-person tent", note: "", donation: null, groupIds: [group.id], lendable: true })).item;
  await call("POST", "/api/items", lena.token, { name: "Aluminium ladder", note: "", donation: null, groupIds: [group.id], lendable: true });
  await call("PUT", `/api/items/${drill.id}/photo`, lena.token, undefined, solidPng(800, 600, [190, 60, 50]));
  await call("PUT", `/api/items/${tent.id}/photo`, lena.token, undefined, solidPng(800, 600, [200, 150, 70]));
  const { today } = await call("GET", "/api/me", sophie.token);
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10);
  const { request } = await call("POST", `/api/items/${tent.id}/requests`, sophie.token, { from: today, until, message: "Camping" });
  await call("POST", `/api/requests/${request.id}/approve`, lena.token, {});
  await call("POST", `/api/requests/${request.id}/handover`, lena.token);
  return { lena, max, drill, tent };
}

async function open(token: string, size: { width: number; height: number }, hash = ""): Promise<{ page: Page; hosts: Set<string> }> {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  const hosts = new Set<string>();
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.protocol === "http:" || url.protocol === "https:") hosts.add(url.host);
  });
  await page.setViewportSize(size);
  await page.goto(`${loaner.baseUrl}/${hash}`);
  return { page, hosts };
}

const shot = async (page: Page, name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name) });
};

for (const size of SIZES) {
  test(`shelf browse at ${size.width}px: Inter loaded, nothing leaves the origin, square photos, lent badge, 44px targets`, { timeout: 60_000 }, async () => {
    const { max } = await seed();
    const { page, hosts } = await open(max.token, size);
    await openShelfLoose(page);
    await page.locator("button.tile", { hasText: "2-person tent" }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll(".tile img.photo").length === 2 && [...document.querySelectorAll<HTMLImageElement>(".tile img.photo")].every((i) => i.naturalWidth > 0));
    await shot(page, `browse-${size.width}.png`);

    const font = await page.evaluate(async () => {
      await document.fonts.load("600 16px Inter");
      return { family: getComputedStyle(document.body).fontFamily, loaded: [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Inter" && f.status === "loaded"), check: document.fonts.check("600 16px Inter") };
    });
    assert.match(font.family, /^"?Inter"?,/);
    assert.ok(font.loaded && font.check, "Inter is loaded from the self-hosted file");
    assert.deepEqual([...hosts], [new URL(loaner.baseUrl).host], "no request leaves the origin");

    for (const r of await page.locator(".tile img.photo").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()))) {
      assert.ok(Math.abs(r.width / r.height - 1) < 0.02, `tile photo is a square window (${r.width}x${r.height})`);
    }
    assert.equal(await page.locator(".tile .lent-badge").innerText(), "Lent");
    assert.match(await page.locator(".tile", { hasText: "2-person tent" }).innerText(), /With Sophie \u00b7 back \d{1,2} \w{3}/);
    const free = await page.locator(".tile .free").innerText();
    assert.equal(free, "Free to borrow");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    const tabs = await page.locator(".ak-tabbar button").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    assert.equal(tabs.length, 4);
    assert.ok(tabs.every((h) => h >= 44), "tab bar targets are at least 44px");
    assert.ok(await page.locator(".ak-tabbar svg").count() === 4, "tab icons are inline svg");
  });

  test(`shelf detail at ${size.width}px: sticky bar sits above the tab bar, clear of the dates, and sends the request`, { timeout: 60_000 }, async () => {
    const { max, drill } = await seed();
    const { page } = await open(max.token, size, `#/item/${drill.id}`);
    await page.locator(".bar").waitFor();
    await page.locator("[data-borrow-item]").click();
    await page.locator("#req-message").waitFor();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await shot(page, `detail-${size.width}.png`);

    const box = await page.evaluate(() => {
      const bar = document.querySelector(".bar")!;
      const sel = [".bar", ".ak-tabbar", ".dates", "#req-message", ".bar button"];
      const [b, tabs, dates, msg, cta] = sel.map((s) => document.querySelector(s)!.getBoundingClientRect());
      return { pos: getComputedStyle(bar).position, bar: b, tabs, dates, msg, cta, text: bar.textContent };
    });
    assert.equal(box.pos, "fixed");
    assert.ok(box.bar.bottom <= box.tabs.top + 0.5, "bar is above the tab bar");
    assert.ok(box.dates.bottom <= box.bar.top && box.msg.bottom <= box.bar.top, "From/Until and message are not covered by the bar");
    assert.ok(box.cta.height >= 44, "Request button is at least 44px tall");
    assert.match(box.text ?? "", /€5.*suggested donation.*Send request/);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".bar button")!).backgroundColor), "rgb(0, 0, 0)", "the kit's light button fill");

    await page.locator("#req-message").fill("Shelves");
    await page.locator(".bar").getByRole("button", { name: "Send request" }).click();
    await page.getByText("Your requests").waitFor();
    await page.locator("article.card", { hasText: "Shelves" }).locator(".pill", { hasText: "Waiting" }).waitFor();
  });
}

test("theme-color: the kit swaps the static metas for one that follows the painted page background, and the manifest is the dark page colour", { timeout: 60_000 }, async () => {
  const html = await (await fetch(`${loaner.baseUrl}/app`)).text();
  const metas = [...html.matchAll(/<meta name="theme-color"[^>]*>/g)].map((m) => m[0]);
  assert.equal(metas.length, 4, "four media-bound metas in the source, for the first paint");
  assert.ok(metas.every((m) => /media=/.test(m)));
  const manifest = await (await fetch(`${loaner.baseUrl}/manifest.webmanifest`)).json();
  assert.equal(String(manifest.theme_color).toLowerCase(), "#000000");
  assert.equal(String(manifest.background_color).toLowerCase(), "#000000");

  const meta = (page: Page) => page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute("content")?.toLowerCase());
  const count = (page: Page) => page.evaluate(() => document.querySelectorAll('meta[name="theme-color"]').length);

  const lightCtx = await loaner.phone({ colorScheme: "light" });
  const light = await lightCtx.newPage();
  await light.goto(`${loaner.baseUrl}/app`);
  await light.waitForFunction(() => document.querySelectorAll('meta[name="theme-color"]').length === 1);
  assert.equal(await meta(light), "#ffffff", "light mode matches the light page background");
  assert.equal(await light.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), "rgb(255, 255, 255)");

  const darkCtx = await loaner.phone({ colorScheme: "dark" });
  const dark = await darkCtx.newPage();
  await dark.goto(`${loaner.baseUrl}/app`);
  await dark.waitForFunction(() => document.querySelectorAll('meta[name="theme-color"]').length === 1);
  assert.equal(await meta(dark), "#000000", "dark mode matches the dark page background");
  assert.equal(await count(dark), 1, "exactly one meta at runtime");
  assert.equal(await dark.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), "rgb(0, 0, 0)");

  await dark.emulateMedia({ colorScheme: "light" });
  await dark.waitForFunction(() => document.querySelector('meta[name="theme-color"]')?.getAttribute("content") === "#ffffff");
  assert.equal(await meta(dark), "#ffffff", "switching the scheme updates the meta");
  await dark.emulateMedia({ colorScheme: "dark" });
  await dark.waitForFunction(() => document.querySelector('meta[name="theme-color"]')?.getAttribute("content") === "#000000");
  assert.equal(await meta(dark), "#000000");
  assert.equal(await count(dark), 1, "still one meta after switching");
});

test("standalone: the top safe area paints the page background and content keeps its padding", { timeout: 60_000 }, async () => {
  const { max, drill } = await seed();
  const ctx = await loaner.phone({ colorScheme: "dark" });
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), max.token);
  await skipWhatsNew(ctx);
  await ctx.addInitScript({
    content: `(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (query) => query === "(display-mode: standalone)"
        ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} }
        : real(query);
    })();`,
  });
  const page = await ctx.newPage();
  await page.setViewportSize(SIZES[0]);
  await page.goto(`${loaner.baseUrl}/#/item/${drill.id}`);
  await page.locator(".page").waitFor();
  const info = await page.evaluate(() => {
    const top = getComputedStyle(document.querySelector(".page")!).paddingTop;
    return {
      standalone: matchMedia("(display-mode: standalone)").matches,
      htmlBg: getComputedStyle(document.documentElement).backgroundColor,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      pagePadTop: top,
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content")?.toLowerCase(),
      statusBarStyle: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute("content"),
      stripClass: document.documentElement.classList.contains("ak-status-strip"),
    };
  });
  assert.equal(info.standalone, true);
  assert.equal(info.htmlBg, "rgb(0, 0, 0)", "html paints the dark page background behind the top inset");
  assert.equal(info.bodyBg, "rgb(0, 0, 0)");
  assert.equal(info.themeColor, "#000000");
  assert.equal(info.statusBarStyle, "black-translucent");
  assert.equal(info.stripClass, true, "the html element carries the kit's ak-status-strip class");
  assert.ok(parseFloat(info.pagePadTop) >= 16, "the page keeps its top padding, so content is not under the status bar");
});

