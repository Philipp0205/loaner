import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openCellarLoose, openShelfLoose } from "./loose-nav.js";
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

/** A person (made through the API) signed in on a fresh phone context, on their Cellar. */
async function person(name: string): Promise<{ token: string; ctx: BrowserContext; page: Page }> {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  return { token: made.token, ctx, page };
}

const sections = (page: Page) => page.locator("section.cellar-shelf");
const names = (page: Page) => sections(page).locator("h2").allTextContents();
/** Waits until the rendered shelf names match (the list redraws from a skeleton or a saved copy first), then asserts. */
async function expectNames(page: Page, expected: string[]): Promise<void> {
  await page
    .waitForFunction(
      (want) => {
        const got = [...document.querySelectorAll("section.cellar-shelf h2")].map((h) => h.textContent);
        return got.length === want.length && got.every((n, i) => n === want[i]);
      },
      expected,
      { timeout: 10_000 },
    )
    .catch(() => {});
  assert.deepEqual(await names(page), expected);
}
const section = (page: Page, name: string) => sections(page).filter({ has: page.getByRole("heading", { name, exact: true }) });

test("the Cellar shows the default shelf and lets me create, rename, reorder and delete shelves", { timeout: 90_000 }, async () => {
  const { ctx, page } = await person("Ida");
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await shelfSide(page, "mine");
  await sections(page).first().waitFor();
  await expectNames(page, ["My shelf"]);
  await openShelfSheet(page, "My shelf");
  assert.equal(await page.locator("[data-menu='delete']").count(), 0, "the last shelf cannot be deleted");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(await page.getByText("Nothing on this shelf yet.").count(), 1);
  assert.equal(await page.locator(".ak-tabbar").getByRole("button", { name: "Shelf" }).count(), 1);

  await addMenu(page, "New shelf");
  await page.locator("[data-shelf-name]").fill("Garage");
  await page.getByRole("button", { name: "Create shelf" }).click();
  await section(page, "Garage").waitFor();
  await expectNames(page, ["My shelf", "Garage"]);

  const garage = sections(page).nth(1);
  await shelfMenu(page, "Garage", "Rename");
  await garage.locator("[data-shelf-name]").fill("Cellar room");
  await garage.getByRole("button", { name: "Save" }).click();
  await section(page, "Cellar room").waitFor();
  await expectNames(page, ["My shelf", "Cellar room"]);

  await shelfMenu(page, "Cellar room", "Move up");
  await page.waitForFunction(() => document.querySelector("section.cellar-shelf h2")?.textContent === "Cellar room");
  await expectNames(page, ["Cellar room", "My shelf"]);
  await openShelfSheet(page, "Cellar room");
  assert.equal(await page.locator("[data-menu='up']").count(), 0, "the top shelf has no Move up");
  await page.getByRole("dialog").getByRole("button", { name: "Move down", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("section.cellar-shelf h2")?.textContent === "My shelf");

  await shelfMenu(page, "Cellar room", "Delete");
  await section(page, "Cellar room").waitFor({ state: "detached" });
  await expectNames(page, ["My shelf"]);
  await ctx.close();
});

test("a shelf with an insert has no Delete, and the insert is tagged Private until it is lent", { timeout: 90_000 }, async () => {
  const { token, ctx, page } = await person("Jan");
  const { group } = await call("POST", "/api/groups", token, { name: "Flat" });
  dropExamples(loaner.db);
  const second = (await call("POST", "/api/shelves", token, { name: "Tools" })).shelf;
  await call("POST", "/api/items", token, { name: "Saw", groupIds: [group.id], shelfId: second.id });
  await call("POST", "/api/items", token, { name: "Drill", groupIds: [group.id], shelfId: second.id, lendable: true });
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await section(page, "Tools").waitFor();
  await openShelfSheet(page, "Tools");
  assert.equal(await page.locator("[data-menu='delete']").count(), 0, "a shelf with inserts keeps no Delete");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await openShelfSheet(page, "My shelf");
  assert.equal(await page.locator("[data-menu='delete']").count(), 1, "the empty shelf can go");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await openCellarLoose(page, section(page, "Tools"));
  const saw = page.locator("article.card", { hasText: "Saw" });
  assert.equal(await saw.locator("[data-lend-tag]").getAttribute("data-lend-tag"), "private");
  assert.match(await saw.locator("[data-lend-tag]").innerText(), /Private/);
  assert.equal(await saw.locator("[data-lend-tag] svg").count(), 1, "a lock glyph marks it");
  const drill = page.locator("article.card", { hasText: "Drill" });
  assert.match(await drill.locator("[data-lend-tag]").innerText(), /Lendable/);
  await ctx.close();
});

test("a private item is hidden from another member on the Shelf until I switch on Lend to my groups", { timeout: 120_000 }, async () => {
  const alice = await person("Alice");
  const bob = await person("Bob");
  const { group } = await call("POST", "/api/groups", alice.token, { name: "Flat 3B" });
  dropExamples(loaner.db);
  await call("POST", `/api/invites/${group.inviteCode}/join`, bob.token);
  await bob.page.goto(`${loaner.baseUrl}/app#/shelf`);
  await bob.page.getByText("Nothing here yet").waitFor();

  // Alice adds an item and leaves Lend to my groups off. The Cellar works, and no group was needed to be picked.
  await alice.page.goto(`${loaner.baseUrl}/app#/mine`);
  await addMenu(alice.page, "Add item");
  await alice.page.locator("#camera-type").click();
  await alice.page.locator("#item-name").fill("Cordless drill");
  assert.equal(await alice.page.locator("#item-lendable").isChecked(), false, "private by default");
  assert.equal(await alice.page.locator("[data-groups]").isVisible(), false, "no group picker while private");
  assert.ok(await alice.page.locator("#item-shelf").inputValue(), "a shelf is preselected");
  await alice.page.getByRole("button", { name: "Add item" }).click();
  await alice.page.getByRole("heading", { level: 1, name: "Cordless drill" }).waitFor();
  await alice.page.locator("[data-lend-tag='private']").waitFor();

  await bob.page.reload();
  await bob.page.getByText("Nothing here yet").waitFor();
  assert.equal(await bob.page.locator("button.tile").count(), 0, "Bob does not see a private item");

  // Alice switches lending on from the edit form. The group picker shows, and Bob now sees it.
  await alice.page.getByRole("button", { name: "Edit", exact: true }).click();
  await alice.page.getByRole("button", { name: "Edit details" }).click();
  await alice.page.locator("#item-lendable").check();
  assert.equal(await alice.page.locator("[data-groups]").isVisible(), true);
  await alice.page.getByRole("button", { name: "Save changes" }).click();
  await alice.page.locator("[data-lend-tag='lendable']").waitFor();

  await bob.page.reload();
  await openShelfLoose(bob.page);
  await bob.page.locator("button.tile", { hasText: "Cordless drill" }).waitFor();

  // Moving the insert to another shelf from the edit form.
  const shelf = (await call("POST", "/api/shelves", alice.token, { name: "Garage" })).shelf;
  await alice.page.getByRole("button", { name: "Edit", exact: true }).click();
  await alice.page.getByRole("button", { name: "Edit details" }).click();
  await alice.page.locator("#item-shelf").selectOption(shelf.id);
  await alice.page.getByRole("button", { name: "Save changes" }).click();
  await alice.page.locator("[data-lend-tag='lendable']").waitFor();
  await alice.page.goto(`${loaner.baseUrl}/app#/mine`);
  await openCellarLoose(alice.page, section(alice.page, "Garage"));
  await alice.page.locator("article.card", { hasText: "Cordless drill" }).waitFor();
  await alice.ctx.close();
  await bob.ctx.close();
});
