import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { addMenu, openShelfSheet, shelfMenu } from "./cellar-menus.js";
import { shelfSide } from "./shelf-nav.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** A person on their Cellar with the given extra shelves (the default "My shelf" comes first). */
async function onCellar(name: string, extraShelves: string[] = []): Promise<{ ctx: BrowserContext; page: Page }> {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  for (const shelf of extraShelves) await call("POST", "/api/shelves", made.token, { name: shelf });
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await page.locator("section.cellar-shelf").first().waitFor();
  return { ctx, page };
}

const shelfNames = (page: Page) => page.locator("section.cellar-shelf h2").allTextContents();
const menuKeys = (page: Page) => page.locator("[data-menu]").evaluateAll((els) => els.map((e) => e.getAttribute("data-menu")));
const closeSheet = async (page: Page) => {
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
};

test("the Cellar header has only the title, + and the bell, and the page has no shelf buttons", { timeout: 90_000 }, async () => {
  const { ctx, page } = await onCellar("Cleo", ["Garage"]);
  await shelfSide(page, "mine");
  assert.equal(await page.getByRole("button", { name: "Add", exact: true }).count(), 1);
  assert.equal(await page.locator("[data-alerts-bell]").count(), 1);
  assert.equal(await page.locator(".native-title-actions button").count(), 2, "+ and the bell only");
  for (const name of ["Print labels", "New shelf", "Rename", "New box", "Move up", "Move down", "Delete", "Add an item"]) {
    assert.equal(await page.getByRole("button", { name, exact: true }).count(), 0, `no ${name} button on the page`);
  }
  await ctx.close();
});

test("the + sheet offers New box, Add item and New shelf", { timeout: 120_000 }, async () => {
  const { ctx, page } = await onCellar("Dina");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  assert.deepEqual(await menuKeys(page), ["new-box", "add-item", "new-shelf"]);
  await closeSheet(page);

  await addMenu(page, "New shelf");
  await page.locator("[data-shelf-name]").fill("Attic");
  await page.getByRole("button", { name: "Create shelf" }).click();
  await page.locator("section.cellar-shelf", { has: page.getByRole("heading", { name: "Attic", exact: true }) }).waitFor();
  assert.deepEqual(await shelfNames(page), ["My shelf", "Attic"]);

  await addMenu(page, "Add item");
  await page.waitForFunction(() => location.hash === "#/mine/new");
  await ctx.close();
});

test("New box from + opens the form on the only shelf, and on the shelf picked when there are several", { timeout: 120_000 }, async () => {
  const one = await onCellar("Eli");
  await addMenu(one.page, "New box");
  await one.page.locator("[data-box-name]").fill("Lone box");
  await one.page.getByRole("button", { name: "Create box" }).click();
  await one.page.getByRole("heading", { level: 1, name: "Lone box" }).waitFor();
  assert.match(one.page.url(), /#\/box\//);
  await one.ctx.close();

  const many = await onCellar("Fred", ["Garage"]);
  await many.page.getByRole("button", { name: "Add", exact: true }).click();
  await many.page.getByRole("dialog").getByRole("button", { name: "New box", exact: true }).click();
  await many.page.getByRole("dialog").getByRole("heading", { name: "Which shelf?" }).waitFor();
  assert.equal(await many.page.getByRole("dialog").filter({ has: many.page.getByRole("heading", { name: "Which shelf?" }) }).locator("[data-menu]").count(), 2, "one row per shelf");
  await many.page.getByRole("dialog").getByRole("button", { name: "Garage", exact: true }).click();
  const garage = many.page.locator("section.cellar-shelf", { has: many.page.getByRole("heading", { name: "Garage", exact: true }) });
  await garage.locator("[data-box-name]").fill("Tools box");
  assert.equal(await many.page.locator("section.cellar-shelf").first().locator("[data-box-form]").count(), 0, "the form is on Garage only");
  await garage.getByRole("button", { name: "Create box" }).click();
  await many.page.getByRole("heading", { level: 1, name: "Tools box" }).waitFor();
  await many.ctx.close();
});

test("tapping a shelf name opens its sheet, with Move up hidden on the first shelf and Move down on the last", { timeout: 120_000 }, async () => {
  const { ctx, page } = await onCellar("Gail", ["Garage", "Attic"]);
  await openShelfSheet(page, "My shelf");
  assert.equal(await page.getByRole("dialog").getByRole("heading", { name: "My shelf" }).count(), 1, "the sheet is titled with the shelf name");
  assert.deepEqual(await menuKeys(page), ["rename", "new-box", "down", "labels", "delete"]);
  await closeSheet(page);
  await openShelfSheet(page, "Garage");
  assert.deepEqual(await menuKeys(page), ["rename", "new-box", "up", "down", "labels", "delete"]);
  await closeSheet(page);
  await openShelfSheet(page, "Attic");
  assert.deepEqual(await menuKeys(page), ["rename", "new-box", "up", "labels", "delete"]);
  await closeSheet(page);
  await ctx.close();
});

test("a long press on a shelf name opens its sheet, a moved press does not", { timeout: 90_000 }, async () => {
  const { ctx, page } = await onCellar("Hugo");
  const name = page.locator("section.cellar-shelf").first().getByRole("button", { name: "My shelf", exact: true });
  const box = (await name.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 40);
  await page.waitForTimeout(700);
  await page.mouse.up();
  assert.equal(await page.getByRole("dialog").count(), 0, "moving cancels the press");

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.getByRole("dialog").waitFor();
  await page.mouse.up();
  assert.equal(await page.getByRole("dialog").count(), 1, "one sheet, not two");
  await ctx.close();
});

test("Move and Rename work from the shelf sheet, and Print labels opens the labels page", { timeout: 120_000 }, async () => {
  const { ctx, page } = await onCellar("Ivy", ["Garage"]);
  await shelfMenu(page, "Garage", "Move up");
  await page.waitForFunction(() => document.querySelector("section.cellar-shelf h2")?.textContent === "Garage");
  assert.deepEqual(await shelfNames(page), ["Garage", "My shelf"]);

  await shelfMenu(page, "Garage", "Rename");
  const garage = page.locator("section.cellar-shelf").first();
  await garage.locator("[data-shelf-name]").fill("Workshop");
  await garage.getByRole("button", { name: "Save" }).click();
  await page.waitForFunction(() => document.querySelector("section.cellar-shelf h2")?.textContent === "Workshop");
  assert.deepEqual(await shelfNames(page), ["Workshop", "My shelf"]);

  await shelfMenu(page, "Workshop", "Print labels");
  await page.waitForFunction(() => location.hash.startsWith("#/labels"));
  await ctx.close();
});

test("the bell still opens Alerts from the Cellar", { timeout: 90_000 }, async () => {
  const { ctx, page } = await onCellar("Jo");
  await page.locator("[data-alerts-bell]").click();
  await page.waitForFunction(() => location.hash === "#/alerts");
  await ctx.close();
});
