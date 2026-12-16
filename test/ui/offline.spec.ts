import assert from "node:assert/strict";
import test from "node:test";
import jpeg from "jpeg-js";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { showInside } from "./show-inside.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown, raw?: Buffer): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (raw) headers["content-type"] = "image/jpeg";
  else if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

type World = {
  token: string; ctx: BrowserContext; page: Page; userId: string;
  garden: string; attic: string; spare: string; spade: string; hoe: string; lamp: string;
  gardenLabel: string;
};

/** One owner with a Garden box (Spade and Hoe, both with a photo), an Attic box (Lamp with a photo) and an empty Spare box. */
async function world(name: string): Promise<World> {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  const token: string = made.token;
  await call("POST", "/api/groups", token, { name: "Flat" });
  const box = async (boxName: string) => (await call("POST", "/api/boxes", token, { name: boxName })).box.id as string;
  const garden = await box("Garden");
  const attic = await box("Attic");
  const spare = await box("Spare");
  const photo = jpeg.encode({ width: 600, height: 500, data: Buffer.alloc(600 * 500 * 4, 180) }, 80).data;
  const item = async (itemName: string, into: string) => {
    const id = (await call("POST", "/api/items", token, { name: itemName })).item.id as string;
    await call("PUT", `/api/items/${id}/photo`, token, undefined, photo);
    await call("PUT", `/api/items/${id}/box`, token, { boxId: into });
    return id;
  };
  const spade = await item("Spade", garden);
  const hoe = await item("Hoe", garden);
  const lamp = await item("Lamp", attic);
  const gardenLabel = (await call("GET", `/api/boxes/${garden}/label`, token)).label.token as string;
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  return { token, ctx, page: await ctx.newPage(), userId: made.user.id, garden, attic, spare, spade, hoe, lamp, gardenLabel };
}

/** Loads the Shelf and the Cellar online, waits for the pre-warm and for the worker to control the page. */
async function warmUp(w: World): Promise<void> {
  const { page } = w;
  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await page.locator("nav.ak-tabbar").waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => (window as any).__boxophilPrewarmed === true, undefined, { timeout: 30_000 });
  await page.evaluate(() => { location.hash = "#/mine"; });
  await page.locator("section.cellar-shelf").first().waitFor();
}

/** Every photo bin shows a decoded picture. */
async function photosShown(page: Page, bins: number): Promise<void> {
  await page.waitForFunction((n) => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>("[data-slot] img.slot-photo")];
    return imgs.length === n && imgs.every((img) => img.complete && img.naturalWidth > 0);
  }, bins, { timeout: 15_000 });
}

const pill = (page: Page) => page.locator("[data-offline-pill]");

/** Waits until the pill is visible and its text contains `text`. */
async function pillSays(page: Page, text: string): Promise<void> {
  await page.waitForFunction((want) => {
    const el = document.querySelector<HTMLElement>("[data-offline-pill]");
    return !!el && !el.hidden && (el.textContent || "").includes(want);
  }, text, { timeout: 15_000 });
}

/** How many writes wait in this phone's outbox. */
const outboxCount = (page: Page): Promise<number> => page.evaluate(() => new Promise<number>((resolve) => {
  const open = indexedDB.open("boxophil-offline");
  open.onsuccess = () => {
    const request = open.result.transaction("outbox").objectStore("outbox").count();
    request.onsuccess = () => resolve(request.result);
  };
}));

/** Where the item is on the server: its box id (null when loose) and how many times the cellar lists it. */
async function whereIs(w: World, itemId: string): Promise<{ boxId: string | null; listed: number }> {
  const { shelves } = await call("GET", "/api/cellar", w.token);
  let boxId: string | null = null;
  let listed = 0;
  for (const shelf of shelves) {
    for (const insert of shelf.inserts) if (insert.id === itemId) listed++;
    for (const box of shelf.boxes) for (const insert of box.inserts) if (insert.id === itemId) { listed++; boxId = box.id; }
  }
  return { boxId, listed };
}

test("offline: a reload with no connection shows the Cellar and an opened box with its photos, and stays signed in", { timeout: 180_000 }, async () => {
  const w = await world("Olga");
  await warmUp(w);
  await w.page.locator(`[data-box="${w.garden}"]`).click();
  await showInside(w.page);
  await photosShown(w.page, 2);
  await w.ctx.setOffline(true);
  await w.page.reload();
  await w.page.locator("nav.ak-tabbar").waitFor();
  await showInside(w.page);
  await photosShown(w.page, 2);
  assert.equal(await w.page.evaluate(() => localStorage.getItem("loaner_token")), w.token, "still signed in");
  await w.page.locator("nav.ak-tabbar").getByRole("button", { name: "Cellar" }).click();
  await w.page.locator(`[data-box="${w.garden}"]`).click();
  await showInside(w.page);
  await photosShown(w.page, 2);
  await pillSays(w.page, "Offline");
  await w.ctx.close();
});

test("offline: a box never opened online opens after the pre-warm, and so does my label link", { timeout: 180_000 }, async () => {
  const w = await world("Pia");
  await warmUp(w);
  await w.ctx.setOffline(true);
  await w.page.reload();
  await w.page.locator("nav.ak-tabbar").waitFor();
  await w.page.evaluate((id) => { location.hash = `#/box/${id}`; }, w.attic);
  await showInside(w.page);
  await w.page.locator(`[data-slot="${w.lamp}"]`).waitFor();
  await photosShown(w.page, 1);
  await w.page.evaluate((token) => { location.hash = `#/b/${token}`; }, w.gardenLabel);
  await w.page.locator(`[data-box-page="${w.garden}"]`).waitFor();
  await showInside(w.page);
  await photosShown(w.page, 2);
  await w.ctx.close();
});

test("offline: take out waits on the phone, then syncs once and the pill says so", { timeout: 180_000 }, async () => {
  const w = await world("Rosa");
  await warmUp(w);
  await w.page.evaluate((id) => { location.hash = `#/box/${id}`; }, w.garden);
  await showInside(w.page);
  await photosShown(w.page, 2);
  await w.ctx.setOffline(true);
  await w.page.locator(`[data-take-out="${w.spade}"]`).click();
  await w.page.locator(`[data-slot="${w.spade}"]`).waitFor({ state: "detached" });
  await pillSays(w.page, "1 change waiting to sync");
  assert.equal(await pill(w.page).getAttribute("data-pending-count"), "1");
  assert.equal((await whereIs(w, w.spade)).boxId, w.garden, "the server has not heard yet");
  await w.ctx.setOffline(false);
  await pillSays(w.page, "All changes synced");
  assert.deepEqual(await whereIs(w, w.spade), { boxId: null, listed: 1 }, "loose, listed exactly once");
  assert.equal(await outboxCount(w.page), 0);
  await w.ctx.close();
});

test("offline: a send that reached the server but lost its answer is retried without applying twice", { timeout: 180_000 }, async () => {
  const w = await world("Tessa");
  await warmUp(w);
  await w.page.evaluate((id) => { location.hash = `#/box/${id}`; }, w.garden);
  await showInside(w.page);
  await photosShown(w.page, 2);
  let puts = 0;
  await w.page.route("**/api/items/*/box", async (route) => {
    puts += 1;
    if (puts > 1) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await w.page.locator(`[data-take-out="${w.spade}"]`).click();
  await w.page.waitForFunction(() => document.querySelectorAll("[data-slot]").length === 1);
  const started = Date.now();
  while ((await outboxCount(w.page)) > 0 && Date.now() - started < 20_000) await w.page.waitForTimeout(200);
  assert.equal(await outboxCount(w.page), 0, "the outbox ends empty");
  assert.equal(puts, 2, "one lost answer, one retry");
  const row = loaner.db.prepare("SELECT COUNT(*) AS n FROM idempotency_keys WHERE user_id = ? AND path = ?").get(w.userId, `/api/items/${w.spade}/box`) as { n: number };
  assert.equal(row.n, 1, "the server remembered the key once");
  assert.deepEqual(await whereIs(w, w.spade), { boxId: null, listed: 1 });
  assert.equal(await w.page.getByText("was changed on another phone").count(), 0, "no conflict note");
  await w.ctx.close();
});

test("offline: a change made elsewhere meanwhile wins, and the person is told", { timeout: 180_000 }, async () => {
  const w = await world("Una");
  await warmUp(w);
  await w.page.evaluate((id) => { location.hash = `#/box/${id}`; }, w.garden);
  await showInside(w.page);
  await photosShown(w.page, 2);
  await w.ctx.setOffline(true);
  await w.page.locator(`[data-take-out="${w.spade}"]`).click();
  await pillSays(w.page, "1 change waiting to sync");
  await call("PUT", `/api/items/${w.spade}/box`, w.token, { boxId: w.spare });
  await w.ctx.setOffline(false);
  await w.page.getByText("Spade was changed on another phone, so we kept that").waitFor({ timeout: 15_000 });
  assert.deepEqual(await whereIs(w, w.spade), { boxId: w.spare, listed: 1 }, "the other box wins");
  assert.equal(await outboxCount(w.page), 0);
  await w.ctx.close();
});
