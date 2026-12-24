import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { showInside } from "./show-inside.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** An owner, a group member and a lendable box with Tent and Mats. */
async function seed(prefix: string) {
  const owner = await call("POST", "/api/auth/start", null, { name: `${prefix}Ana`, email: `${prefix}ana@example.com` });
  const guest = await call("POST", "/api/auth/start", null, { name: `${prefix}Ben`, email: `${prefix}ben@example.com` });
  const { group } = await call("POST", "/api/groups", owner.token, { name: "Friends" });
  dropExamples(loaner.db);
  await call("POST", `/api/invites/${group.inviteCode}/join`, guest.token);
  const { box } = await call("POST", "/api/boxes", owner.token, { name: "Camping", lendable: true, groupIds: [group.id] });
  const items = [];
  for (const name of ["Tent", "Mats"]) {
    const { item } = await call("POST", "/api/items", owner.token, { name, lendable: true, groupIds: [group.id] });
    await call("PUT", `/api/items/${item.id}/box`, owner.token, { boxId: box.id });
    items.push(item);
  }
  return { owner, guest, box, items };
}

/** The open box for one person, with a recorder that notes every flying copy that ever shows up. */
async function openBox(token: string, boxId: string, reduced = false) {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${loaner.baseUrl}/app#/box/${boxId}`);
  await showInside(page);
  await page.evaluate(`(() => {
    const seen = { clones: 0, withSheet: 0 };
    window.__hand = seen;
    const tick = () => {
      if (document.querySelector("[data-hand-clone]")) {
        seen.clones += 1;
        if (document.querySelector("[data-in-hand]")) seen.withSheet += 1;
      }
      requestAnimationFrame(tick);
    };
    tick();
  })()`);
  return { ctx, page };
}

const clones = (page: Page) => page.locator("[data-hand-clone]");
const seenClones = (page: Page) => page.evaluate(() => (window as any).__hand.clones as number);
/** Waits until the recorder has seen more flying frames than `flights`: a new flight started. */
const flewAfter = (page: Page, flights: number) => page.waitForFunction((n) => (window as any).__hand.clones > n, flights);
const photo = (page: Page, id: string) => page.locator(`[data-slot-photo="${id}"]`);

/** The open box as the person sees it: one entry per slot with its name. */
const layout = (page: Page) => page.evaluate(() => [...document.querySelectorAll("[data-slot]")].map((slot) => `${(slot as HTMLElement).dataset.slot}:${slot.querySelector(".slot-name")?.textContent}:${slot.classList.contains("lifted")}`));

test("tapping an insert flies a copy of it into the sheet, then the copy is gone", { timeout: 120_000 }, async () => {
  const s = await seed("l");
  const { ctx, page } = await openBox(s.owner.token, s.box.id);
  const before = await layout(page);
  const slotBox = (await photo(page, s.items[0].id).boundingBox())!;
  await photo(page, s.items[0].id).click();
  await clones(page).waitFor({ state: "attached" });
  const flying = await clones(page).first().evaluate((node) => ({ id: (node as HTMLElement).dataset.slotPhoto ?? null, inert: node.getAttribute("aria-hidden"), fixed: getComputedStyle(node).position, html: node.innerHTML.length }));
  assert.equal(flying.id, null, "the copy is not a second tappable slot photo");
  assert.equal(flying.inert, "true");
  assert.equal(flying.fixed, "fixed", "the copy lives in a fixed layer");
  assert.ok(flying.html > 0, "the copy shows the insert");
  assert.equal(await photo(page, s.items[0].id).count(), 1, "only the real slot photo answers to its selector");
  const start = (await clones(page).first().boundingBox())!;
  assert.ok(Math.abs(start.x - slotBox.x) < 40 && Math.abs(start.y - slotBox.y) < 40, "the copy starts at the slot");
  await page.locator("[data-in-hand]").waitFor();
  await clones(page).waitFor({ state: "detached" });
  assert.ok((await page.evaluate(() => (window as any).__hand.withSheet as number)) > 0, "the copy was in the air while the sheet was up");
  assert.equal(await clones(page).count(), 0);
  assert.equal(await page.locator("[data-in-hand]").count(), 1, "the sheet stays");
  assert.equal(await page.locator(".slot.lifted").count(), 1, "the slot shows an empty outline while the thing is in hand");
  assert.equal((await call("GET", `/api/boxes/${s.box.id}`, s.owner.token)).box.inserts.length, 2, "nothing was saved");
  assert.deepEqual((await layout(page)).map((x) => x.replace(/:(true|false)$/, "")), before.map((x) => x.replace(/:(true|false)$/, "")));
  await ctx.close();
});

test("Put back drops the sheet and flies the copy back into its slot, leaving nothing behind", { timeout: 120_000 }, async () => {
  const s = await seed("p");
  const { ctx, page } = await openBox(s.owner.token, s.box.id);
  const before = await layout(page);
  const slotBox = (await photo(page, s.items[0].id).boundingBox())!;
  await photo(page, s.items[0].id).click();
  await page.locator("[data-in-hand]").waitFor();
  await clones(page).waitFor({ state: "detached" });
  const flights = await seenClones(page);
  await page.locator("[data-in-hand-put-back]").click();
  await clones(page).waitFor({ state: "attached" });
  await flewAfter(page, flights);
  const back = (await clones(page).first().boundingBox())!;
  assert.ok(back.width < 200, "the copy is small while it shrinks into its slot");
  await clones(page).waitFor({ state: "detached" });
  await page.locator("[data-in-hand]").waitFor({ state: "detached" });
  assert.equal(await page.locator(".slot.lifted").count(), 0, "the slot shows its photo again");
  assert.deepEqual(await layout(page), before, "the open box is unchanged");
  const after = (await photo(page, s.items[0].id).boundingBox())!;
  assert.ok(Math.abs(after.x - slotBox.x) < 1 && Math.abs(after.y - slotBox.y) < 1, "the slot did not move");
  assert.equal((await call("GET", `/api/boxes/${s.box.id}`, s.owner.token)).box.inserts.length, 2, "nothing was saved");
  await ctx.close();
});

test("dismissing the sheet by its backdrop also puts the thing back, for a borrower too", { timeout: 120_000 }, async () => {
  const s = await seed("d");
  const { ctx, page } = await openBox(s.guest.token, s.box.id);
  const before = await layout(page);
  await photo(page, s.items[1].id).click();
  await page.locator("[data-in-hand]").waitFor();
  await clones(page).waitFor({ state: "detached" });
  const flights = await seenClones(page);
  await page.locator(".ak-scrim").click({ position: { x: 20, y: 40 } });
  await clones(page).waitFor({ state: "attached" });
  await flewAfter(page, flights);
  await clones(page).waitFor({ state: "detached" });
  await page.locator("[data-in-hand]").waitFor({ state: "detached" });
  assert.equal(await page.locator(".slot.lifted").count(), 0);
  assert.deepEqual(await layout(page), before, "the open box is unchanged");
  await ctx.close();
});

test("Escape puts the thing back too", { timeout: 120_000 }, async () => {
  const s = await seed("e");
  const { ctx, page } = await openBox(s.owner.token, s.box.id);
  await photo(page, s.items[0].id).click();
  await page.locator("[data-in-hand]").waitFor();
  await clones(page).waitFor({ state: "detached" });
  const flights = await seenClones(page);
  await page.keyboard.press("Escape");
  await clones(page).waitFor({ state: "attached" });
  await flewAfter(page, flights);
  await clones(page).waitFor({ state: "detached" });
  assert.equal(await page.locator(".slot.lifted").count(), 0);
  await ctx.close();
});

test("Details leaves for the item page with no flight and nothing left behind", { timeout: 120_000 }, async () => {
  const s = await seed("n");
  const { ctx, page } = await openBox(s.owner.token, s.box.id);
  await photo(page, s.items[0].id).click();
  await page.locator("[data-in-hand]").waitFor();
  await clones(page).waitFor({ state: "detached" });
  const flights = await seenClones(page);
  await page.locator("[data-in-hand-details]").click();
  await page.waitForFunction((id) => location.hash === `#/item/${id}`, s.items[0].id);
  await page.locator("[data-in-hand]").waitFor({ state: "detached" });
  assert.equal(await seenClones(page), flights, "no put-back flight");
  assert.equal(await clones(page).count(), 0);
  await ctx.close();
});

test("with reduced motion, taking in hand and putting back are instant and no copy flies", { timeout: 120_000 }, async () => {
  const s = await seed("r");
  const { ctx, page } = await openBox(s.owner.token, s.box.id, true);
  await photo(page, s.items[0].id).click();
  await page.locator("[data-in-hand]").waitFor();
  assert.equal(await clones(page).count(), 0, "no copy while taking in hand");
  assert.equal(await page.locator(".slot.lifted").count(), 0, "no outline either");
  await page.locator("[data-in-hand-put-back]").click();
  await page.locator("[data-in-hand]").waitFor({ state: "detached" });
  assert.equal(await clones(page).count(), 0, "no copy while putting back");
  assert.equal(await seenClones(page), 0, "no copy was ever added");
  await ctx.close();
});
