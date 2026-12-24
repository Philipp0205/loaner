import assert from "node:assert/strict";
import test from "node:test";
import { signUp, useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { shelfSide } from "./shelf-nav.js";

const loaner = useLoaner();

test("signing in lands on Shared, the Shelf tab's first side, Mine is its second side, and #/mine, #/shelf and #/browse still load", { timeout: 90_000 }, async () => {
  const ctx = await loaner.phone();
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await signUp(page, loaner.baseUrl, "Cora");

  const bar = page.locator(".ak-tabbar");
  assert.deepEqual((await bar.locator("button").allInnerTexts()).map((text) => text.trim()), ["Shelf", "Scan", "Chat", "You"]);
  await page.getByRole("heading", { name: "No groups yet" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/shelf");
  assert.equal(await bar.getByRole("button", { name: "Shelf" }).getAttribute("aria-current"), "page");
  assert.equal(await bar.getByRole("button", { name: "Cellar" }).count(), 0, "no tab is called Cellar any more");

  await page.evaluate(async () => {
    const headers = { "content-type": "application/json", authorization: `Bearer ${localStorage.getItem("loaner_token")}` };
    await fetch("/api/groups", { method: "POST", headers, body: JSON.stringify({ name: "Flat 3B" }) });
  });
  await page.reload();
  await shelfSide(page, "shared");

  await page.locator("[data-side-switch]").getByRole("button", { name: "Mine" }).click();
  await shelfSide(page, "mine");
  assert.equal(new URL(page.url()).hash, "#/mine");
  assert.equal(await bar.getByRole("button", { name: "Shelf" }).getAttribute("aria-current"), "page");

  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await page.reload();
  await shelfSide(page, "mine");
  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await page.reload();
  await shelfSide(page, "shared");

  await page.goto(`${loaner.baseUrl}/app#/browse`);
  await page.reload();
  await shelfSide(page, "shared");
  assert.equal(new URL(page.url()).hash, "#/shelf");

  // An empty hash and an unknown route both open Shared.
  await page.goto(`${loaner.baseUrl}/app#/nowhere`);
  await page.reload();
  await shelfSide(page, "shared");
  assert.equal(new URL(page.url()).hash, "#/shelf");
  await ctx.close();
});
