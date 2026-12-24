import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { addMenu } from "./cellar-menus.js";
import { boxMenu } from "./box-menu.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { showInside } from "./show-inside.js";
import { openCellarLoose, openShelfLoose } from "./loose-nav.js";
import { shelfSide } from "./shelf-nav.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** A person (made through the API) signed in on a fresh phone context. */
async function person(name: string): Promise<{ token: string; ctx: BrowserContext; page: Page }> {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  return { token: made.token, ctx, page };
}

test("Cellar: make a red box, put an insert in, take it out, delete the box and find the insert loose", { timeout: 120_000 }, async () => {
  const { token, ctx, page } = await person("Mona");
  await call("POST", "/api/items", token, { name: "Tent pegs" });
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  const shelf = page.locator("section.cellar-shelf").first();
  await shelf.locator("[data-virtual-box]").waitFor();
  await openCellarLoose(page);
  await page.locator("article.card", { hasText: "Tent pegs" }).waitFor();
  await page.goBack();
  await shelf.locator("[data-virtual-box]").waitFor();

  await addMenu(page, "New box");
  const swatches = shelf.locator("[data-color-swatch]");
  assert.equal(await swatches.count(), 7, "seven colors");
  assert.deepEqual(await swatches.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label"))), ["Gray", "Blue", "Red", "Green", "Yellow", "Black", "Natural"]);
  await shelf.locator("[data-box-name]").fill("Camping <b>box</b>");
  await shelf.getByRole("radio", { name: "Red" }).check();
  await shelf.getByRole("button", { name: "Create box" }).click();
  // A new box opens straight away; its actions are behind the ... button.
  await page.getByRole("heading", { level: 1, name: "Camping <b>box</b>" }).waitFor();
  await page.locator("[data-box-more]").waitFor();
  assert.equal(await page.locator("[data-box-add], [data-box-empty-add]").count(), 0, "no inline Add item");
  await page.goBack();
  const crate = shelf.locator("button.crate-tile[data-box]");
  await crate.waitFor();
  assert.equal(await crate.getAttribute("data-color"), "red");
  assert.match((await crate.locator("svg").textContent()) ?? "", /Camping <b>box<\/b>/, "the name is shown as text, not parsed");
  assert.match((await crate.locator("svg").textContent()) ?? "", /0 inserts/);
  assert.equal(await shelf.locator("[data-box-form]").count(), 0, "the form closed");

  await crate.click();
  await page.waitForFunction(() => location.hash.startsWith("#/box/"));
  await page.getByRole("heading", { level: 1, name: "Camping <b>box</b>" }).waitFor();
  assert.equal(await page.locator("[data-box-color]").getAttribute("data-box-color"), "red");
  await showInside(page);
  assert.match(await page.locator("[data-inside]").innerText(), /No inserts in this box yet/);

  await boxMenu(page, "put-in");
  await page.locator("#put-in-select").selectOption({ label: "Tent pegs" });
  await page.locator("[data-put-in]").click();
  await page.locator("[data-slot]", { hasText: "Tent pegs" }).waitFor();
  assert.match((await page.locator("[data-box-count]").textContent()) ?? "", /^1 insert, 1 in the box/);

  await page.locator("[data-slot-photo]").click();
  await page.locator("[data-in-hand-put-back]").click();
  await page.locator("[data-in-hand]").waitFor({ state: "detached" });
  await page.locator("[data-slot]").waitFor();
  assert.match((await page.locator("[data-box-count]").textContent()) ?? "", /^1 insert, 1 in the box/, "put back keeps it in the box");

  // Delete: the confirm says the inserts stay, and the insert is loose in the Cellar afterwards.
  let message = "";
  page.once("dialog", (dialog) => { message = dialog.message(); });
  await boxMenu(page, "delete");
  await shelfSide(page, "mine");
  assert.match(message, /inserts stay in your Cellar as loose inserts/);
  const after = page.locator("section.cellar-shelf").first();
  await after.locator("[data-virtual-box]").waitFor();
  assert.equal(await after.locator("button.crate-tile[data-box]").count(), 0, "the box is gone");
  await openCellarLoose(page);
  await page.locator("article.card", { hasText: "Tent pegs" }).waitFor();
  await ctx.close();
});

test("Cellar: a box can change color, shelf and sharing, and the item form has a Box select", { timeout: 120_000 }, async () => {
  const { token, ctx, page } = await person("Nils");
  const { group } = await call("POST", "/api/groups", token, { name: "Flat" });
  const garage = (await call("POST", "/api/shelves", token, { name: "Garage" })).shelf;
  const box = (await call("POST", "/api/boxes", token, { name: "Tools" })).box;
  const item = (await call("POST", "/api/items", token, { name: "Saw" })).item;
  await page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await page.getByRole("heading", { level: 1, name: "Tools" }).waitFor();

  await boxMenu(page, "edit");
  await page.getByRole("radio", { name: "Green" }).check();
  await page.locator("#box-shelf").selectOption(garage.id);
  await page.locator("#box-page-lendable").check();
  await page.locator(`[data-group="${group.id}"]`).check();
  await page.locator("[data-save-box]").click();
  await page.locator("[data-lend-tag='lendable']").waitFor();
  await page.locator("[data-box-color='green']").waitFor();
  const saved = (await call("GET", `/api/boxes/${box.id}`, token)).box;
  assert.deepEqual([saved.color, saved.shelfId, saved.lendable, saved.groupIds], ["green", garage.id, true, [group.id]]);

  // The edit form: choosing the box moves the insert to the box's shelf, and None takes it out again.
  await page.goto(`${loaner.baseUrl}/app#/mine/edit/${item.id}`);
  await page.locator("#item-box").selectOption(box.id);
  assert.equal(await page.locator("#item-shelf").inputValue(), garage.id, "the shelf follows the box");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("heading", { level: 1, name: "Saw" }).waitFor();
  assert.equal((await call("GET", `/api/boxes/${box.id}`, token)).box.inserts.length, 1);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  assert.equal(await page.locator("#item-page-box").inputValue(), box.id, "the item page Box select shows it");
  await page.locator("#item-page-box").selectOption("");
  await page.waitForFunction(() => (document.querySelector("#item-page-box") as HTMLSelectElement).value === "");
  assert.equal((await call("GET", `/api/boxes/${box.id}`, token)).box.inserts.length, 0);
  await ctx.close();
});

test("Shelf: a member sees a lendable box with only its lendable inserts, and a lendable insert of a private box in the Loose stuff crate", { timeout: 120_000 }, async () => {
  const alice = await person("Alice");
  const bob = await person("Bob");
  const { group } = await call("POST", "/api/groups", alice.token, { name: "Flat 3B" });
  dropExamples(loaner.db);
  await call("POST", `/api/invites/${group.inviteCode}/join`, bob.token);
  const lendableBox = (await call("POST", "/api/boxes", alice.token, { name: "Raclette box", color: "yellow", lendable: true, groupIds: [group.id] })).box;
  const privateBox = (await call("POST", "/api/boxes", alice.token, { name: "Secret box", color: "black" })).box;
  const make = async (name: string, extra: Record<string, unknown>) => (await call("POST", "/api/items", alice.token, { name, ...extra })).item.id as string;
  const grill = await make("Grill", { lendable: true, groupIds: [group.id] });
  const diary = await make("Diary", {});
  const lamp = await make("Lamp", { lendable: true, groupIds: [group.id] });
  const hidden = await make("Hidden thing", {});
  for (const [id, box] of [[grill, lendableBox.id], [diary, lendableBox.id], [lamp, privateBox.id], [hidden, privateBox.id]]) await call("PUT", `/api/items/${id}/box`, alice.token, { boxId: box });

  await bob.page.goto(`${loaner.baseUrl}/app#/shelf`);
  const crate = bob.page.locator("button.crate-tile[data-box]");
  await crate.waitFor();
  assert.equal(await crate.count(), 1, "only the shared lendable box");
  assert.equal(await crate.getAttribute("data-color"), "yellow");
  assert.match((await crate.textContent()) ?? "", /Raclette box/);
  assert.match((await crate.textContent()) ?? "", /1 insert\b/);
  assert.equal(await bob.page.locator("[data-loose]").count(), 0, "no loose heading any more");
  assert.equal(await bob.page.locator("[data-virtual-box]").getAttribute("aria-label"), "Loose stuff, 1 insert");
  await openShelfLoose(bob.page);
  const tiles = bob.page.locator("button.tile");
  await tiles.first().waitFor();
  assert.deepEqual((await tiles.locator(".name").allTextContents()).sort(), ["Lamp"], "the lendable insert of the private box shows loose");
  const body = await bob.page.locator("main").innerText();
  assert.ok(!body.includes("Secret box") && !body.includes("Diary") && !body.includes("Hidden thing"), "nothing private leaks");
  await bob.page.goBack();
  await crate.waitFor();

  // The box page: the crate on top and only the insert Bob may see, no owner actions.
  await crate.click();
  await bob.page.getByRole("heading", { level: 1, name: "Raclette box" }).waitFor();
  const inside = bob.page.locator("[data-slot]");
  await showInside(bob.page);
  await inside.first().waitFor();
  assert.deepEqual(await inside.locator(".slot-name").allTextContents(), ["Grill"]);
  assert.equal(await bob.page.locator("[data-take-out], [data-put-in], [data-box-delete], [data-box-more]").count(), 1, "only the ... button, no owner actions");
  await bob.page.locator("[data-box-more]").click();
  assert.deepEqual(await bob.page.locator("[data-menu]").evaluateAll((els) => els.map((el) => el.getAttribute("data-menu"))), ["history"], "a borrower only sees the loan history");
  await bob.page.keyboard.press("Escape");
  assert.match(await bob.page.locator("main").innerText(), /From Alice/);

  // A box that is hidden from Bob is a 404 page, and the lamp does not name it.
  await bob.page.goto(`${loaner.baseUrl}/app#/box/${privateBox.id}`);
  await bob.page.getByText("box not found").waitFor();
  await bob.page.goto(`${loaner.baseUrl}/app#/item/${lamp}`);
  await bob.page.getByRole("heading", { level: 1, name: "Lamp" }).waitFor();
  assert.ok(!(await bob.page.locator("main").innerText()).includes("Secret box"));
  await alice.ctx.close();
  await bob.ctx.close();
});
