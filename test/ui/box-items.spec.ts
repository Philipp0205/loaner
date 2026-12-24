import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { addMenu } from "./cellar-menus.js";
import { boxMenu } from "./box-menu.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { showInside } from "./show-inside.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string, body?: unknown): Promise<any> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** Opens the Add item form from the box page and waits until the Where select has its options. */
async function openAddForm(page: Page): Promise<void> {
  await boxMenu(page, "add");
  await page.locator("#item-name").waitFor();
  await page.locator("#item-insert option", { hasText: "Tool case" }).waitFor({ state: "attached" });
}

const addItemButton = (page: Page) => page.getByRole("button", { name: "Add item", exact: true });

test("Box: create a box, add items into an insert and loose, and see them in the top view", { timeout: 180_000 }, async () => {
  const made = await fetch(`${loaner.baseUrl}/api/auth/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ida", email: "ida@example.com" }) }).then((r) => r.json());
  const token = made.token as string;
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();

  // Creating a box lands on its page; adding the first item is behind the ... button.
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  const shelf = page.locator("section.cellar-shelf").first();
  await addMenu(page, "New box");
  await shelf.locator("[data-box-name]").fill("Workshop");
  await shelf.getByRole("button", { name: "Create box" }).click();
  await page.getByRole("heading", { level: 1, name: "Workshop" }).waitFor();
  await page.locator("[data-box-more]").waitFor();
  const boxId = (await page.evaluate(() => location.hash)).replace("#/box/", "");
  assert.ok(boxId.length > 5, "the hash names the new box");
  await call("POST", "/api/items", token, { name: "Tool case", boxId });
  await page.reload();
  await showInside(page);
  await page.locator("[data-slot]", { hasText: "Tool case" }).waitFor();

  // Add item: preselected box, the Where select, one submit into an insert, then back on the box page.
  await openAddForm(page);
  assert.equal(await page.locator("#item-box").inputValue(), boxId, "the box is preselected");
  assert.equal(await page.locator("#item-shelf").isDisabled(), true, "the shelf follows the box");
  assert.deepEqual(await page.locator("#item-insert option").allTextContents(), ["Loose in the box", "Tool case"]);
  await page.locator("#item-name").fill("Drill bits");
  await page.locator("#item-insert").selectOption({ label: "Tool case" });
  await addItemButton(page).click();
  await page.getByRole("heading", { level: 1, name: "Workshop" }).waitFor();
  await showInside(page);
  await page.locator("[data-slot-holds]", { hasText: "Holds: Drill bits" }).waitFor();

  // Add and add another: a loose item, then the form starts over but keeps box and insert.
  await openAddForm(page);
  await page.locator("#item-name").fill("Gloves");
  await page.getByRole("button", { name: "Add and add another" }).click();
  await page.waitForFunction(() => (document.querySelector("#item-name") as HTMLInputElement).value === "" && document.activeElement?.id === "item-name");
  assert.equal(await page.locator("#item-box").inputValue(), boxId, "the box is kept");
  await page.locator("#item-name").fill("Screws");
  await page.locator("#item-insert").selectOption({ label: "Tool case" });
  await addItemButton(page).click();
  await page.getByRole("heading", { level: 1, name: "Workshop" }).waitFor();
  await showInside(page);
  await page.locator("[data-slot-holds]", { hasText: "Holds: Drill bits, Screws" }).waitFor();
  assert.deepEqual((await page.locator("[data-slot] .slot-name").allTextContents()).sort(), ["Gloves", "Tool case"], "only top-level items in the top view");
  assert.match(await page.locator("[data-box-count]").textContent() ?? "", /^2 inserts/, "the header counts top-level items only");

  // The insert page lists what is inside and adds into it.
  await page.getByRole("button", { name: "Open Tool case" }).click();
  await page.locator("[data-in-hand-details]").click();
  await page.locator("[data-inside-list] a", { hasText: "Drill bits" }).waitFor();
  assert.equal(await page.locator("[data-inside-list] a").count(), 2);
  await page.locator("[data-insert-add]").click();
  await page.locator("#item-insert option", { hasText: "Tool case" }).waitFor({ state: "attached" });
  await page.waitForFunction(() => (document.querySelector("#item-insert") as HTMLSelectElement).selectedOptions[0]?.textContent === "Tool case");

  // An item inside an insert names it.
  await page.goto(`${loaner.baseUrl}/app#/box/${boxId}`);
  await showInside(page);
  await page.getByRole("button", { name: "Open Tool case" }).click();
  await page.locator("[data-in-hand-details]").click();
  await page.locator("[data-inside-list] a", { hasText: "Screws" }).click();
  await page.locator("[data-in-insert]", { hasText: "In Tool case" }).waitFor();

  // Offline: saving shows the connection message, and the button stays on the box page.
  await page.goto(`${loaner.baseUrl}/app#/box/${boxId}`);
  await page.locator("[data-box-more]").waitFor();
  await openAddForm(page);
  await page.locator("#item-name").fill("Offline thing");
  await ctx.setOffline(true);
  await addItemButton(page).click();
  await page.getByText("You are offline. This needs a connection.").waitFor();
  await ctx.setOffline(false);
  await ctx.close();
});
