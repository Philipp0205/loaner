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
async function setup(name: string, ctx: BrowserContext | null = null) {
  const made = await fetch(`${loaner.baseUrl}/api/auth/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.com` }) }).then((r) => r.json());
  const token = made.token as string;
  const context = ctx ?? await loaner.phone();
  await context.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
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

test("Lid: during the flight the lid is visibly off the box", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Ivo");
  const start = await page.locator("button[data-lid]").boundingBox();
  await page.locator("button[data-lid]").click();
  await page.waitForTimeout(150);
  const lid = await page.evaluate(() => {
    const el = document.querySelector("[data-lid]");
    if (!el) return null;
    const s = getComputedStyle(el);
    return { transform: s.transform, top: el.getBoundingClientRect().top, slab: Number(getComputedStyle(el.querySelector(".lid-slab")!).opacity) };
  });
  assert.ok(lid, "the lid is still there mid flight");
  assert.notEqual(lid.transform, "none");
  assert.ok(lid.slab > 0.9, `the lid front is visible (${lid.slab})`);
  assert.ok(lid.top < start!.y, "the lid has risen");
  await page.locator("button[data-lid]").waitFor({ state: "detached" });
  await assertOpen(page);
  await context.close();
});

test("Lid: the set aside lid goes back to the closed box, and the lid opens again", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Cleo");
  assert.equal(await page.locator("[data-lid-aside]").count(), 0, "no set aside lid while closed");
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  await page.locator("[data-lid-aside]").click();
  await page.locator("[data-crate]").waitFor();
  assert.equal(await page.locator(".box-hero [data-inside]").count(), 0, "top view left the hero");
  assert.equal(await page.locator("[data-inside]").count(), 0, "top view is gone again");
  assert.equal(await page.locator("[data-lid-aside]").count(), 0);
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  await context.close();
});

test("Lid: the set aside lid stays above the tab bar on a phone with both banners", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Mina");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => (window as any).AppKit.installPrompt.show());
  await page.locator("#ak-install-prompt").waitFor();
  await page.locator("#confirm-banner").waitFor();
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  const bounds = await page.evaluate(() => {
    const aside = document.querySelector("[data-lid-aside]")?.getBoundingClientRect();
    const tabs = document.querySelector(".ak-tabbar")?.getBoundingClientRect();
    return aside && tabs ? { top: aside.top, bottom: aside.bottom, tabTop: tabs.top, height: innerHeight } : null;
  });
  assert.ok(bounds, "the set aside lid and the tab bar are present");
  assert.ok(bounds.top >= 0, "the set aside lid is inside the viewport");
  assert.ok(bounds.bottom <= bounds.tabTop, "the set aside lid is above the tab bar");
  assert.ok(bounds.bottom <= bounds.height, "the set aside lid is fully visible");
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
  const { context, page } = await setup("Rae");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("button[data-lid]").click();
  await assertOpen(page);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, "nothing animated");
  await addFromTopView(page);
  await context.close();
});

