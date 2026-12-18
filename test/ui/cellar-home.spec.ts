import assert from "node:assert/strict";
import test from "node:test";
import { signUp, useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

test("signing in lands on Shared, the first tab, Cellar is the second tab, and #/mine, #/shelf and #/browse still load", { timeout: 90_000 }, async () => {
  const ctx = await loaner.phone();
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await signUp(page, loaner.baseUrl, "Cora");

  const bar = page.locator(".ak-tabbar");
  assert.deepEqual((await bar.locator("button").allInnerTexts()).map((text) => text.trim()), ["Shared", "Cellar", "Scan", "Chat", "You"]);
  await page.getByRole("heading", { name: "No groups yet" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/shelf");
  assert.equal(await bar.getByRole("button", { name: "Shared" }).getAttribute("aria-current"), "page");
  assert.equal(await bar.getByRole("button", { name: "Shelf" }).count(), 0, "no tab is called Shelf any more");

  await page.evaluate(async () => {
    const headers = { "content-type": "application/json", authorization: `Bearer ${localStorage.getItem("loaner_token")}` };
    await fetch("/api/groups", { method: "POST", headers, body: JSON.stringify({ name: "Flat 3B" }) });
  });
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Shared" }).waitFor();

  await bar.getByRole("button", { name: "Cellar" }).click();
  await page.getByRole("heading", { level: 1, name: "Cellar" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/mine");
  assert.equal(await bar.getByRole("button", { name: "Cellar" }).getAttribute("aria-current"), "page");

  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Cellar" }).waitFor();
  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Shared" }).waitFor();

  await page.goto(`${loaner.baseUrl}/app#/browse`);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Shared" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/shelf");

  // An empty hash and an unknown route both open Shared.
  await page.goto(`${loaner.baseUrl}/app#/nowhere`);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Shared" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/shelf");
  await ctx.close();
});
