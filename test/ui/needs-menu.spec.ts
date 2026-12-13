import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

const person = async (name: string) =>
  (await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` })).token as string;

/** Ana owns a tent, Ben asked for it and posted a wanted item. Fake data only. */
async function seed(prefix: string) {
  const ana = await person(`${prefix}Ana`);
  const ben = await person(`${prefix}Ben`);
  const { group } = await call("POST", "/api/groups", ana, { name: "Flat 3B" });
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben);
  const { item } = await call("POST", "/api/items", ana, { name: "Tent", groupIds: [group.id], lendable: true });
  const { today } = await call("GET", "/api/me", ben);
  await call("POST", `/api/items/${item.id}/requests`, ben, { from: today, until: today, message: "" });
  await call("POST", `/api/groups/${group.id}/wanted`, ben, { text: "a tile cutter" });
  return { ana };
}

async function open(token: string): Promise<Page> {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await page.locator("[data-needs-menu]").waitFor();
  return page;
}

const hash = (page: Page) => new URL(page.url()).hash;
const sheet = (page: Page) => page.getByRole("dialog", { name: "Requests and wanted" });

test("the menu next to the bell counts a request and a wanted post, and each row opens its screen with a back button", { timeout: 120_000 }, async () => {
  const { ana } = await seed("Menu");
  const page = await open(ana);
  const badge = page.locator("[data-needs-count]");
  await badge.waitFor();
  assert.equal((await badge.textContent())?.trim(), "2");
  assert.equal(await page.locator("[data-requests-button]").count(), 0, "no Requests button in the header");
  assert.equal(await page.locator("[data-wanted-section]").count(), 0, "no Wanted section on the Shelf");
  const menu = (await page.locator("[data-needs-menu]").boundingBox())!;
  const bell = (await page.locator("[data-alerts-bell]").boundingBox())!;
  assert.ok(menu.x + menu.width <= bell.x + 1, "left of the bell");

  await page.locator("[data-needs-menu]").click();
  await sheet(page).waitFor();
  assert.deepEqual(await page.locator("[data-needs-row]").allInnerTexts().then((t) => t.map((s) => s.replace(/\s+/g, " ").trim())), ["Requests 1", "Wanted 1"]);

  await page.locator("[data-needs-row='requests']").click();
  await page.getByRole("heading", { level: 1, name: "Requests" }).waitFor();
  assert.equal(hash(page), "#/requests");
  await page.locator("#requests-back").click();
  await page.getByRole("heading", { level: 1, name: "Shared" }).waitFor();
  assert.equal(hash(page), "#/shelf");

  await page.locator("[data-needs-menu]").click();
  await page.locator("[data-needs-row='wanted']").click();
  await page.getByRole("heading", { level: 1, name: "Wanted" }).waitFor();
  assert.equal(hash(page), "#/wanted");
  await page.locator("article[data-wanted]", { hasText: "a tile cutter" }).waitFor();
  await page.locator("#wanted-screen-ask").waitFor();
  await page.locator("#wanted-screen-back").click();
  await page.getByRole("heading", { level: 1, name: "Shared" }).waitFor();
  assert.equal(hash(page), "#/shelf");
});

test("the bubble appears beside the mascot and tapping it opens the sheet", { timeout: 120_000 }, async () => {
  const { ana } = await seed("Bubble");
  const page = await open(ana);
  const bubble = page.locator(".ak-speech-bubble");
  await bubble.waitFor();
  assert.match(await bubble.innerText(), /would like your Tent/);
  const mascot = (await page.locator("[data-mascot]").boundingBox())!;
  const said = (await bubble.boundingBox())!;
  assert.ok(said.x >= mascot.x + mascot.width, "to the right of the mascot");
  await bubble.click();
  await sheet(page).waitFor();
  assert.equal(await bubble.count(), 0, "the bubble goes away once tapped");
});
