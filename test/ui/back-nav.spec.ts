import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { showInside } from "./show-inside.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** Ana owns a lendable Camping box (with a Stove), a loose Rope and a private loose Diary. Ben is in her group. */
async function seed(prefix: string) {
  const ana = (await call("POST", "/api/auth/start", null, { name: `${prefix}Ana`, email: `${prefix}ana@example.com` })).token as string;
  const ben = (await call("POST", "/api/auth/start", null, { name: `${prefix}Ben`, email: `${prefix}ben@example.com` })).token as string;
  const { group } = await call("POST", "/api/groups", ana, { name: "Flat" });
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben);
  const box = (await call("POST", "/api/boxes", ana, { name: "Camping", lendable: true, groupIds: [group.id] })).box;
  const make = async (name: string, lendable: boolean) =>
    (await call("POST", "/api/items", ana, { name, lendable, groupIds: lendable ? [group.id] : [] })).item.id as string;
  const stove = await make("Stove", true);
  await call("PUT", `/api/items/${stove}/box`, ana, { boxId: box.id });
  const rope = await make("Rope", true);
  const diary = await make("Diary", false);
  return { ana, ben, box, stove, rope, diary };
}

async function open(token: string, route: string): Promise<Page> {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#${route}`);
  return page;
}

const itemBack = (page: Page) => page.locator("button.fab[aria-label='Back']");
const boxBack = (page: Page) => page.locator("[data-back]");

/** Waits for the route, since a screen is swapped in after the hash changes. */
async function at(page: Page, route: string): Promise<void> {
  await page.waitForFunction((r) => location.hash === r, route);
}

test("borrower: Shelf, box, item, then Back lands on the box and then the Shelf", { timeout: 120_000 }, async () => {
  const s = await seed("Bor");
  const page = await open(s.ben, "/shelf");
  await page.locator(`button.crate-tile[data-box='${s.box.id}']`).click();
  await at(page, `#/box/${s.box.id}`);
  await showInside(page);
  await page.locator(`[data-slot-photo='${s.stove}']`).click();
  await page.locator("[data-in-hand-ask]").click();
  await at(page, `#/item/${s.stove}/messages`);
  await page.locator("button[aria-label='Back']").click();
  await at(page, `#/box/${s.box.id}/open`);
  await page.locator("[data-slot]").waitFor();
  await boxBack(page).click();
  await at(page, `#/box/${s.box.id}`);
  await boxBack(page).click();
  await at(page, "#/shelf");
  await page.locator(`button.crate-tile[data-box='${s.box.id}']`).waitFor();
});

test("borrower: Shelf, loose box, item, then Back lands on the loose box and then the Shelf", { timeout: 120_000 }, async () => {
  const s = await seed("Bl");
  const page = await open(s.ben, "/shelf");
  await page.locator("[data-virtual-box]").click();
  await at(page, "#/shelf/loose");
  await page.locator(`[data-loose-tiles] button.tile[data-item='${s.rope}']`).click();
  await at(page, `#/item/${s.rope}`);
  await page.locator("h1", { hasText: "Rope" }).waitFor();
  await itemBack(page).click();
  await at(page, "#/shelf/loose");
  await page.locator(`[data-slot-photo='${s.rope}']`).click();
  await at(page, `#/item/${s.rope}`);
  await page.locator("h1", { hasText: "Rope" }).waitFor();
  await itemBack(page).click();
  await at(page, "#/shelf/loose");
  await boxBack(page).click();
  await at(page, "#/shelf");
});

test("owner: Cellar, box, item, then Back lands on the box and then the Cellar", { timeout: 120_000 }, async () => {
  const s = await seed("Own");
  const page = await open(s.ana, "/mine");
  await page.locator(`button.crate-tile[data-box='${s.box.id}']`).click();
  await at(page, `#/box/${s.box.id}`);
  await showInside(page);
  await page.locator(`[data-slot='${s.stove}'] [data-slot-photo]`).click();
  await page.locator("[data-in-hand-details]").click();
  await at(page, `#/item/${s.stove}`);
  await page.locator("h1", { hasText: "Stove" }).waitFor();
  await itemBack(page).click();
  await at(page, `#/box/${s.box.id}/open`);
  await page.locator("[data-slot]").waitFor();
  await boxBack(page).click();
  await at(page, `#/box/${s.box.id}`);
  await boxBack(page).click();
  await at(page, "#/mine");
  await page.locator(`button.crate-tile[data-box='${s.box.id}']`).waitFor();
});

test("owner: a box on a second shelf and the loose box of a shelf go back the same way", { timeout: 120_000 }, async () => {
  const s = await seed("Sh");
  const shelf = (await call("POST", "/api/shelves", s.ana, { name: "Garage" })).shelf;
  await call("PATCH", `/api/boxes/${s.box.id}`, s.ana, { shelfId: shelf.id });
  const page = await open(s.ana, "/mine");
  const section = page.locator(`section.cellar-shelf[data-shelf-id='${shelf.id}']`);
  await section.locator(`button.crate-tile[data-box='${s.box.id}']`).click();
  await at(page, `#/box/${s.box.id}`);
  await showInside(page);
  await page.locator(`[data-slot='${s.stove}'] [data-slot-photo]`).click();
  await page.locator("[data-in-hand-details]").click();
  await at(page, `#/item/${s.stove}`);
  await page.locator("h1", { hasText: "Stove" }).waitFor();
  await itemBack(page).click();
  await at(page, `#/box/${s.box.id}/open`);
  await boxBack(page).click();
  await at(page, `#/box/${s.box.id}`);
  await boxBack(page).click();
  await at(page, "#/mine");

  await page.locator(`section.cellar-shelf:not([data-shelf-id='${shelf.id}']) [data-virtual-box]`).click();
  await page.locator("[data-virtual-page='cellar']").waitFor();
  const loose = await page.evaluate(() => location.hash);
  await page.locator(`[data-item='${s.rope}'] button`, { hasText: "Open" }).click();
  await at(page, `#/item/${s.rope}`);
  await page.locator("h1", { hasText: "Rope" }).waitFor();
  await itemBack(page).click();
  await at(page, loose);
  await boxBack(page).click();
  await at(page, "#/mine");
});

test("deep link: an item goes back to its box, a loose one to the Cellar or the loose box", { timeout: 120_000 }, async () => {
  const s = await seed("Deep");
  const inBox = await open(s.ben, `/item/${s.stove}`);
  await itemBack(inBox).click();
  await at(inBox, `#/box/${s.box.id}`);

  const ownerBox = await open(s.ana, `/item/${s.stove}`);
  await itemBack(ownerBox).click();
  await at(ownerBox, `#/box/${s.box.id}`);

  const ownerLoose = await open(s.ana, `/item/${s.rope}`);
  await itemBack(ownerLoose).click();
  await at(ownerLoose, "#/mine");

  const borrowerLoose = await open(s.ben, `/item/${s.rope}`);
  await itemBack(borrowerLoose).click();
  await at(borrowerLoose, "#/shelf/loose");
});

test("deep link: a box goes back to the Cellar for the owner and the Shelf for anyone else", { timeout: 120_000 }, async () => {
  const s = await seed("DeepB");
  const owner = await open(s.ana, `/box/${s.box.id}`);
  await boxBack(owner).click();
  await at(owner, "#/mine");

  const borrower = await open(s.ben, `/box/${s.box.id}`);
  await boxBack(borrower).click();
  await at(borrower, "#/shelf");
});
