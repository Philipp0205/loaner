import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { boxMenu } from "./box-menu.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string, body?: unknown): Promise<any> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** A signed in owner with a box holding one insert and one loose item, on the box page. */
async function setup(name: string, ctx: BrowserContext | null = null, noVt = false) {
  const made = await fetch(`${loaner.baseUrl}/api/auth/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.com` }) }).then((r) => r.json());
  const token = made.token as string;
  const context = ctx ?? await loaner.phone();
  await context.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  if (noVt) await context.addInitScript(() => { (document as any).startViewTransition = undefined; });
  await skipWhatsNew(context);
  const box = (await call("POST", "/api/boxes", token, { name: "Camping box", color: "green" })).box;
  await call("POST", "/api/items", token, { name: "Tent", boxId: box.id });
  await call("POST", "/api/items", token, { name: "Spare lamp" });
  const page = await context.newPage();
  await page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await page.locator("[data-crate]").waitFor();
  return { context, page, box };
}

/** Where the top view sits: inside the hero, with no crate front left. */
async function assertOpen(page: Page) {
  await page.locator(".box-hero [data-inside]").waitFor();
  assert.equal(await page.locator("[data-crate]").count(), 0, "the crate front is gone");
  assert.equal(await page.locator("[data-inside]").count(), 1, "the top view is shown once");
  assert.equal(await page.locator("button[data-lid]").count(), 0, "no lid after opening");
}

async function addFromTopView(page: Page) {
  await boxMenu(page, "put-in");
  await page.locator("#put-in-select").selectOption({ label: "Spare lamp" });
  await page.locator("[data-put-in]").click();
  await page.locator("[data-slot]", { hasText: "Spare lamp" }).waitFor();
  await assertOpen(page);
}

test("Lid: the label still renames, then the lid opens the box into the top view and it stays open", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Lena");
  assert.equal(await page.locator("[data-crate]").count(), 1, "the crate front is shown first");
  assert.equal(await page.locator("[data-inside]").count(), 0, "no top view while closed");
  assert.equal(await page.locator(".box-hero [data-inside]").count(), 0);

  await page.locator("[data-box-title-edit]").click();
  await page.locator("input[data-box-name]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("[data-box-title-edit]").waitFor();

  const lid = page.locator("button[data-lid]");
  assert.ok(await lid.getAttribute("aria-label"));
  await lid.click();
  await assertOpen(page);
  assert.equal(await page.locator("[data-box-more]").count(), 1, "the ... button stays");

  await addFromTopView(page);
  await context.close();
});

test("Lid: during the swing the lid is visibly open", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Ivo");
  await page.locator("button[data-lid]").click();
  await page.waitForTimeout(150);
  const flap = await page.evaluate(() => {
    const el = document.querySelector(".lid-flap");
    if (!el) return null;
    const s = getComputedStyle(el);
    return { transform: s.transform, opacity: Number(s.opacity), height: el.getBoundingClientRect().height };
  });
  assert.ok(flap, "the flap is still there mid swing");
  assert.notEqual(flap.transform, "none");
  assert.notEqual(flap.transform, "matrix(1, 0, 0, 1, 0, 0)");
  assert.ok(flap.opacity > 0.9, `the flap is visible (${flap.opacity})`);
  await page.locator("button[data-lid]").waitFor({ state: "detached" });
  await assertOpen(page);
  await context.close();
});

test("Lid: the old snapshot fades out early so no ghost lingers", { timeout: 120_000 }, async () => {
  const context = await loaner.phone();
  await context.addInitScript(() => {
    const w = window as any;
    const o = document.startViewTransition?.bind(document);
    if (o) document.startViewTransition = ((cb: any) => { const t = o(cb); t.ready.then(() => { w.__ready = performance.now(); }).catch(() => {}); return t; }) as any;
  });
  const { page } = await setup("Ola", context);
  await page.locator("button[data-lid]").click();
  await page.waitForFunction(() => (window as any).__ready, undefined, { timeout: 10_000 });
  await page.waitForTimeout(50);
  const seen = await page.evaluate(() => {
    const root = document.documentElement;
    if (!("lid" in root.dataset)) return null; // the morph already ended on a slow box
    const old = Number(getComputedStyle(root, "::view-transition-old(box-view)").opacity);
    const now = Number(getComputedStyle(root, "::view-transition-new(box-view)").opacity);
    return { old, now };
  });
  if (seen !== null) {
    assert.ok(seen.old < 0.05, `the old snapshot is invisible early (${seen.old})`);
    assert.ok(seen.now > 0.95, `the new snapshot is opaque early (${seen.now})`);
  }
  await assertOpen(page);
  await context.close();
});

test("Lid: Close the lid goes back to the closed box, and the lid opens again", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Cleo");
  assert.equal(await page.locator("[data-lid-close]").count(), 0, "no close button while closed");
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  await page.locator("[data-lid-close]").click();
  await page.locator("[data-crate]").waitFor();
  assert.equal(await page.locator(".box-hero [data-inside]").count(), 0, "top view left the hero");
  assert.equal(await page.locator("[data-inside]").count(), 0, "top view is gone again");
  assert.equal(await page.locator("[data-lid-close]").count(), 0);
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  await context.close();
});

test("Lid: close button stays above the tab bar on a phone with both banners", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Mina");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => (window as any).AppKit.installPrompt.show());
  await page.locator("#ak-install-prompt").waitFor();
  await page.locator("#confirm-banner").waitFor();
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  const bounds = await page.evaluate(() => {
    const close = document.querySelector("[data-lid-close]")?.getBoundingClientRect();
    const tabs = document.querySelector(".ak-tabbar")?.getBoundingClientRect();
    return close && tabs ? { top: close.top, bottom: close.bottom, tabTop: tabs.top, height: innerHeight } : null;
  });
  assert.ok(bounds, "close button and tab bar are present");
  assert.ok(bounds.top >= 0, "close button is inside the viewport");
  assert.ok(bounds.bottom <= bounds.tabTop, "close button is above the tab bar");
  assert.ok(bounds.bottom <= bounds.height, "close button is fully visible");
  await context.close();
});

test("Lid: the keyboard opens it", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Kai");
  await page.locator("button[data-lid]").focus();
  await page.keyboard.press("Enter");
  await assertOpen(page);
  await context.close();
});

test("Lid: reduced motion switches the view at once", { timeout: 120_000 }, async () => {
  const context = await loaner.phone();
  await context.addInitScript(() => { (window as any).__vt = 0; const o = document.startViewTransition?.bind(document); if (o) document.startViewTransition = ((cb: any) => { (window as any).__vt += 1; return o(cb); }) as any; });
  const { page } = await setup("Rae", context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  assert.equal(await page.evaluate(() => (window as any).__vt), 0, "no view transition ran");
  await addFromTopView(page);
  await context.close();
});

test("Lid: without View Transitions the DOM just updates", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Noa", null, true);
  assert.equal(await page.evaluate(() => typeof (document as any).startViewTransition), "undefined");
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  await context.close();
});
