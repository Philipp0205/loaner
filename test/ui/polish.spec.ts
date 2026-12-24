import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/**
 * An owner with one box holding a Tent, on a phone with the given user agent. The page records every clone
 * and lid flight in window.__seen and every vibrate call (when stubbed) in window.__vibes.
 */
async function setup(name: string, { userAgent, reduced = false, stub = true }: { userAgent: string; reduced?: boolean; stub?: boolean }) {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  dropExamples(loaner.db);
  const box = (await call("POST", "/api/boxes", made.token, { name: "Camping box", color: "green" })).box;
  const item = (await call("POST", "/api/items", made.token, { name: "Tent", boxId: box.id })).item;
  const ctx = await loaner.phone({ userAgent });
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await ctx.addInitScript((stubbed) => {
    const w = window as any;
    w.__vibes = [];
    w.__seen = 0;
    if (stubbed) navigator.vibrate = (pattern) => { w.__vibes.push(pattern); return true; };
    const note = () => {
      const lid = document.querySelector("[data-lid]");
      if (document.querySelector("[data-hand-clone], .flying-crate") || lid?.getAnimations({ subtree: true }).length) w.__seen += 1;
      requestAnimationFrame(note);
    };
    requestAnimationFrame(note);
  }, stub);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
  return { ctx, page, box, item };
}

const tile = (page: Page, id: string) => page.locator(`button.crate-tile[data-box='${id}']`);
const seen = (page: Page) => page.evaluate(() => (window as any).__seen as number);
const vibes = (page: Page) => page.evaluate(() => (window as any).__vibes as unknown[]);
const clones = (page: Page) => page.locator("[data-hand-clone], .flying-crate").count();
const settled = (page: Page) => page.waitForFunction(() => !document.querySelector("[data-hand-clone], .flying-crate"));

/** Shelf, pull the box out, lid off, take the Tent in hand, put it back. Calls `after` with the vibrate calls so far. */
async function walk(page: Page, boxId: string, itemId: string, after?: (step: string) => Promise<void>) {
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await tile(page, boxId).waitFor();
  await tile(page, boxId).click();
  await page.locator(".box-hero > [data-crate]").waitFor();
  await settled(page);
  await after?.("pull");
  await page.locator(".box-hero button[data-lid]").click();
  await page.locator(".box-hero [data-inside]").waitFor();
  await settled(page);
  await after?.("lid");
  await page.locator(`[data-slot-photo="${itemId}"]`).click();
  await page.locator("[data-in-hand]").waitFor();
  await settled(page);
  await page.locator("[data-in-hand-put-back]").click();
  await page.locator("[data-in-hand]").waitFor({ state: "detached" });
  await settled(page);
  await after?.("put");
}

test("reduced motion: pull out, Back, lid off and on, taking in hand and putting back are instant with no clone", { timeout: 120_000 }, async () => {
  const { ctx, page, box, item } = await setup("Rae", { userAgent: ANDROID, reduced: true });
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await tile(page, box.id).click();
  await page.locator(".box-hero > [data-crate]").waitFor();
  assert.equal(await clones(page), 0, "no clone after pulling out");
  await page.locator("[data-back]").click();
  await tile(page, box.id).waitFor();
  assert.equal(await clones(page), 0, "no clone after Back");
  assert.equal(await page.locator("button.crate-tile.pulled").count(), 0);

  await tile(page, box.id).click();
  await page.locator(".box-hero button[data-lid]").click();
  await page.locator("[data-lid-aside]").waitFor();
  assert.equal(await page.locator(".box-hero [data-inside]").count(), 1, "the top view shows at once");
  assert.equal(await page.locator("[data-lid-aside]").evaluate((el) => el.getAnimations().length), 0, "the lid did not fly");
  await page.locator("[data-lid-aside]").click();
  await page.locator(".box-hero button[data-lid]").waitFor();
  assert.equal(await page.locator(".box-hero button[data-lid]").evaluate((el) => el.getAnimations({ subtree: true }).length), 0, "the lid came back with no flight");

  await page.locator(".box-hero button[data-lid]").click();
  await page.locator(`[data-slot-photo="${item.id}"]`).click();
  await page.locator("[data-in-hand]").waitFor();
  assert.equal(await clones(page), 0, "no clone in hand");
  assert.equal(await page.locator(".slot.lifted").count(), 0);
  await page.locator("[data-in-hand-put-back]").click();
  await page.locator("[data-in-hand]").waitFor({ state: "detached" });
  assert.equal(await clones(page), 0, "no clone when put back");
  assert.equal(await seen(page), 0, "no clone or lid flight was ever seen");
  assert.deepEqual(await vibes(page), [], "no tick under reduced motion");
  await ctx.close();
});

test("Android: pulling out, lifting the lid and putting back each tick once, 8 to 10 ms", { timeout: 120_000 }, async () => {
  const { ctx, page, box, item } = await setup("Ana", { userAgent: ANDROID });
  const counts: Record<string, unknown[]> = {};
  await walk(page, box.id, item.id, async (step) => { counts[step] = await vibes(page); });
  assert.equal(counts.pull.length, 1, "one tick for the pull");
  assert.equal(counts.lid.length, 2, "one more for the lid");
  const all = await vibes(page);
  assert.equal(all.length, 3, "one more for the put back, and no other ticks");
  for (const value of all) assert.ok(typeof value === "number" && value >= 8 && value <= 10, `tick ${String(value)} ms`);
  await ctx.close();
});

for (const [label, userAgent] of [["iPhone", IPHONE], ["desktop Chrome", DESKTOP]] as const) {
  test(`${label}: vibrate is never called`, { timeout: 120_000 }, async () => {
    const { ctx, page, box, item } = await setup(`Vic${label.length}`, { userAgent });
    await walk(page, box.id, item.id);
    assert.deepEqual(await vibes(page), []);
    await ctx.close();
  });
}
