import assert from "node:assert/strict";
import test from "node:test";
import { signUp, useLoaner } from "./harness.js";

const loaner = useLoaner();

test("a new group shows the Camping box with an Example tag, and opening it shows the 6 inserts", { timeout: 120_000 }, async () => {
  const ctx = await loaner.phone();
  const page = await ctx.newPage();
  await signUp(page, loaner.baseUrl, "Eve");
  await page.getByRole("heading", { name: "No groups yet" }).waitFor();
  await page.locator("#group-name").fill("Flat 3B");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.locator(".ak-tabbar").getByRole("button", { name: "Shelf" }).click();

  const crate = page.locator("button.crate-tile[data-box]", { hasText: "Example" });
  await crate.waitFor();
  assert.match((await crate.locator("svg").textContent()) ?? "", /Camping box/);
  assert.equal(await crate.locator("[data-example-tag]").textContent(), "Example");

  await crate.click();
  await page.waitForFunction(() => location.hash.startsWith("#/box/"));
  await page.getByRole("heading", { level: 1, name: "Camping box" }).waitFor();
  assert.equal(await page.locator(".box-title [data-example-tag]").textContent(), "Example");
  assert.match(await page.locator("[data-example-hint]").innerText(), /Example box to show how Boxophil works/);
  const inserts = page.locator("[data-box-inserts] [data-box-insert]");
  assert.equal(await inserts.count(), 6);
  const text = await page.locator("[data-box-inserts]").innerText();
  for (const name of ["Tent", "Sleeping bag", "Sleeping mats", "Camping stove", "Lamp", "Dishes"]) assert.ok(text.includes(name), name);
  await ctx.close();
});
