import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string, body?: unknown): Promise<any> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** An owner on the Cellar with one box, ready to tap into it. */
async function setup(name: string) {
  const made = await fetch(`${loaner.baseUrl}/api/auth/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.com` }) }).then((r) => r.json());
  const token = made.token as string;
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const box = (await call("POST", "/api/boxes", token, { name: "Camping box", color: "green" })).box;
  await call("POST", "/api/items", token, { name: "Tent", boxId: box.id });
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await page.locator(`button.crate-tile[data-box='${box.id}']`).click();
  await page.locator("[data-crate]").waitFor();
  return { ctx, page, box };
}

const at = (page: Page, hash: string) => page.waitForFunction((h) => location.hash === h, hash);
const openLid = async (page: Page) => {
  await page.locator("button[data-lid]").click();
  await page.locator(".box-hero [data-inside]").waitFor();
};
const assertClosedOn = async (page: Page, id: string) => {
  await page.locator("[data-crate]").waitFor();
  await at(page, `#/box/${id}`);
  assert.equal(await page.locator("[data-inside]").count(), 0, "no top view while closed");
};

for (const how of ["the in-app back button", "page.goBack()"]) {
  test(`Lid back: ${how} closes the lid on the same box, a second back leaves it`, { timeout: 120_000 }, async () => {
    const { ctx, page, box } = await setup(how === "page.goBack()" ? "Gil" : "Bea");
    const back = () => (how === "page.goBack()" ? page.goBack() : page.locator("[data-back]").click());
    await openLid(page);
    await at(page, `#/box/${box.id}/open`);
    await back();
    await assertClosedOn(page, box.id);
    await back();
    await at(page, "#/mine");
    await page.locator(`button.crate-tile[data-box='${box.id}']`).waitFor();
    await ctx.close();
  });
}

test("Lid back: closing with the set aside lid and opening again leaves no extra entries", { timeout: 120_000 }, async () => {
  const { ctx, page, box } = await setup("Hal");
  const before = await page.evaluate(() => history.length);
  for (let i = 0; i < 3; i++) {
    await openLid(page);
    await page.locator("[data-lid-aside]").click();
    await assertClosedOn(page, box.id);
  }
  await openLid(page);
  await page.locator("[data-lid-aside]").click();
  await assertClosedOn(page, box.id);
  assert.equal(await page.evaluate(() => history.length), before + 1, "at most the one forward entry is left, none stacked");
  await page.goBack();
  await at(page, "#/mine");
  await ctx.close();
});

test("Lid back: a deep link to the open route shows the lid open and the set aside lid goes to the closed box", { timeout: 120_000 }, async () => {
  const { ctx, page, box } = await setup("Ida");
  await page.goto(`${loaner.baseUrl}/app#/box/${box.id}/open`);
  await page.reload();
  await page.locator(".box-hero [data-inside]").waitFor();
  await page.locator("[data-lid-aside]").click();
  await assertClosedOn(page, box.id);
  await ctx.close();
});
