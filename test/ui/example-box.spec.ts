import assert from "node:assert/strict";
import test from "node:test";
import { signUp, useLoaner } from "./harness.js";
import { showInside } from "./show-inside.js";

const loaner = useLoaner();

test("a new group shows the Camping box with an Example tag, and opening it shows the 6 inserts", { timeout: 120_000 }, async () => {
  const ctx = await loaner.phone();
  const page = await ctx.newPage();
  const thumbs: string[] = [];
  page.on("request", (request) => { if (/\/photos\/[^/]+\?thumb=1$/.test(request.url())) thumbs.push(request.url()); });
  await signUp(page, loaner.baseUrl, "Eve");
  await page.locator(".ak-tabbar").getByRole("button", { name: "Shared" }).click();
  await page.getByRole("heading", { name: "No groups yet" }).waitFor();
  await page.locator("#group-name").fill("Flat 3B");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.locator(".ak-tabbar").getByRole("button", { name: "Shared" }).click();

  const crate = page.locator("button.crate-tile[data-box]", { hasText: "Example" });
  await crate.waitFor();
  assert.match((await crate.locator("svg").textContent()) ?? "", /Camping box/);
  assert.equal(await crate.locator("[data-example-tag]").textContent(), "Example");

  await crate.click();
  await page.waitForFunction(() => location.hash.startsWith("#/box/"));
  await page.getByRole("heading", { level: 1, name: "Camping box" }).waitFor();
  assert.equal(await page.locator(".box-title [data-example-tag]").textContent(), "Example");
  assert.match(await page.locator("[data-example-hint]").innerText(), /Example box to show how Boxophil works/);
  const inserts = page.locator("[data-inside] [data-slot]");
  assert.equal(await page.locator("[data-slot]").count(), 0, "closed: no inserts");
  await showInside(page);
  assert.equal(await inserts.count(), 6);
  const text = await page.locator("[data-inside]").innerText();
  for (const name of ["Tent", "Sleeping bag", "Sleeping mats", "Camping stove", "Lamp", "Dishes"]) assert.ok(text.includes(name), name);
  await inserts.nth(5).locator("img").waitFor();
  assert.equal(await page.locator("[data-inside] [data-slot] img").count(), 6, "every bin shows its photo");
  assert.equal(await page.locator("[data-inside] [data-slot-placeholder]").count(), 0);
  assert.equal(thumbs.length, 6, `thumb requests: ${thumbs.join(" ")}`);
  await ctx.close();
});
