import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string, body?: unknown): Promise<any> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** An owner with one box and a page that records every flying clone that ever appears in window.__flights. */
async function setup(name: string, reduced = false) {
  const made = await fetch(`${loaner.baseUrl}/api/auth/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.com` }) }).then((r) => r.json());
  const token = made.token as string;
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await ctx.addInitScript(() => {
    (window as any).__flights = 0;
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) if ((node as Element).classList?.contains("flying-crate")) (window as any).__flights += 1;
    }).observe(document, { childList: true, subtree: true });
  });
  await skipWhatsNew(ctx);
  const box = (await call("POST", "/api/boxes", token, { name: "Camping box", color: "green" })).box;
  await call("POST", "/api/items", token, { name: "Tent", boxId: box.id });
  const page = await ctx.newPage();
  if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
  return { ctx, page, box };
}

const tile = (page: Page, id: string) => page.locator(`button.crate-tile[data-box='${id}']`);
const flights = (page: Page) => page.evaluate(() => (window as any).__flights as number);
const clones = (page: Page) => page.locator(".flying-crate").count();
const at = (page: Page, hash: string) => page.waitForFunction((h) => location.hash === h, hash);

test("Pull out: tapping a box flies a clone while the slot fades to an outline, then it lands and the clone is gone", { timeout: 60_000 }, async () => {
  const { ctx, page, box } = await setup("Pia");
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await tile(page, box.id).waitFor();
  // Hold the box page back, so the shelf is still there to show the slot.
  await page.route(`**/api/boxes/${box.id}`, async (route) => { await new Promise((r) => setTimeout(r, 600)); await route.continue(); });
  await tile(page, box.id).click();
  await page.locator(".flying-crate").waitFor({ state: "attached" });
  assert.equal(await tile(page, box.id).evaluate((el) => el.classList.contains("pulled")), true, "the slot is an outline");
  await page.locator("[data-box-page]").waitFor();
  await page.waitForFunction(() => document.getAnimations().some((a) => (a.effect as KeyframeEffect).target?.classList.contains("flying-crate")));
  assert.equal(await page.evaluate(() => document.documentElement.hasAttribute("data-ak-nav")), false, "no page slide fights the clone");
  await page.locator(".flying-crate").waitFor({ state: "detached" });
  assert.equal(await clones(page), 0);
  assert.equal(await page.locator(".box-hero > [data-crate]").evaluate((el) => (el as HTMLElement).style.opacity), "", "the hero crate is shown");
  await at(page, `#/box/${box.id}`);
  await ctx.close();
});

test("Pull out: Back flies the box to its slot, the slot comes back and the clone is removed", { timeout: 60_000 }, async () => {
  const { ctx, page, box } = await setup("Quin");
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await tile(page, box.id).click();
  await page.locator(".box-hero > [data-crate]").waitFor();
  await page.locator(".flying-crate").waitFor({ state: "detached" });
  const before = await flights(page);
  await page.locator("[data-back]").click();
  await page.waitForFunction(() => document.querySelector(".flying-crate") && document.querySelector("button.crate-tile.pulled"));
  assert.equal(await flights(page), before + 1, "one clone flew back");
  await page.locator(".flying-crate").waitFor({ state: "detached" });
  await at(page, "#/mine");
  assert.equal(await page.locator("button.crate-tile.pulled").count(), 0, "the slot is restored");
  assert.equal(await tile(page, box.id).locator("[data-crate]").evaluate((el) => (el as HTMLElement).style.opacity), "");
  await ctx.close();
});

test("Pull out: with reduced motion, opening a box and going back is instant with no clone", { timeout: 60_000 }, async () => {
  const { ctx, page, box } = await setup("Rae", true);
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await tile(page, box.id).click();
  await page.locator(".box-hero > [data-crate]").waitFor();
  assert.equal(await clones(page), 0);
  await page.locator("[data-back]").click();
  await at(page, "#/mine");
  await tile(page, box.id).waitFor();
  assert.equal(await clones(page), 0);
  assert.equal(await flights(page), 0, "no clone was ever added");
  assert.equal(await page.locator("button.crate-tile.pulled").count(), 0);
  await ctx.close();
});

test("Pull out: a direct link to a box shows it with no clone and no errors", { timeout: 60_000 }, async () => {
  const { ctx, page, box } = await setup("Sol");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await page.locator(".box-hero > [data-crate]").waitFor();
  assert.equal(await flights(page), 0, "no flight without a tap on the shelf");
  await page.locator("[data-back]").click();
  await at(page, "#/mine");
  await tile(page, box.id).waitFor();
  await page.locator(".flying-crate").waitFor({ state: "detached" });
  assert.equal(await page.locator("button.crate-tile.pulled").count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});
