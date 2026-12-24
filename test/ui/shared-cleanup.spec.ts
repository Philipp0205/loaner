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

/** Ana and Ben share a group whose example box is removed. With `tent`, Ana shares a tent. Fake data only. */
async function seed(prefix: string, tent: boolean) {
  const ana = await person(`${prefix}Ana`);
  const ben = await person(`${prefix}Ben`);
  const { group } = await call("POST", "/api/groups", ana, { name: "Flat 3B" });
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben);
  const { boxes } = await call("GET", `/api/groups/${group.id}/shelf`, ana);
  for (const box of boxes) await call("DELETE", `/api/boxes/${box.id}`, ana);
  const item = tent ? (await call("POST", "/api/items", ana, { name: "Tent", groupIds: [group.id], lendable: true })).item : null;
  return { ana, ben, group, item };
}

/** Ben asks for the tent and Ana approves and hands it over. Returns the request id. */
async function lendTent({ ana, ben, item }: Awaited<ReturnType<typeof seed>>): Promise<string> {
  const { today } = await call("GET", "/api/me", ben);
  const { request } = await call("POST", `/api/items/${item.id}/requests`, ben, { from: today, until: today, message: "" });
  await call("POST", `/api/requests/${request.id}/approve`, ana);
  await call("POST", `/api/requests/${request.id}/handover`, ana);
  return request.id;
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

const shared = (page: Page) => page.locator(".ak-tabbar").getByRole("button", { name: "Shared" }).click();

test("a filled shelf with nothing lent has no mascot and no Available only", { timeout: 90_000 }, async () => {
  const page = await open((await seed("Fill", true)).ben);
  await page.locator("button.crate-tile").first().waitFor();
  assert.equal(await page.locator("[data-mascot]").count(), 0);
  assert.equal(await page.getByText("Need something?").count(), 0);
  assert.equal(await page.locator("#available-only").isVisible(), false);
});

test("an empty shelf shows the mascot, and tapping it opens the Ask the group form", { timeout: 90_000 }, async () => {
  const page = await open((await seed("Empty", false)).ben);
  await page.getByRole("heading", { name: "Nothing here yet" }).waitFor();
  const box = (await page.locator(".empty [data-mascot]").boundingBox())!;
  assert.equal(Math.round(box.width), 96);
  assert.equal(await page.locator("[data-mascot]").evaluate((b) => getComputedStyle(b).borderTopWidth), "0px");
  assert.equal(await page.locator("#available-only").isVisible(), false);
  await page.locator("[data-mascot]").click();
  await page.getByRole("dialog", { name: "Does anyone have ...?" }).waitFor();
});

test("Available only appears once something is lent out and it filters", { timeout: 120_000 }, async () => {
  const data = await seed("Lent", true);
  await lendTent(data);
  const page = await open(data.ben);
  await page.locator("button.crate-tile").first().waitFor();
  await page.locator("#available-only").check();
  await page.getByText("Nothing available right now").waitFor();
  await page.locator("#available-only").uncheck();
  await page.locator("button.crate-tile").first().waitFor();
});

test("when nothing is lent any more the filter hides and stops filtering", { timeout: 120_000 }, async () => {
  const data = await seed("Back", true);
  const requestId = await lendTent(data);
  const page = await open(data.ben);
  await page.locator("#available-only").check();
  await page.getByText("Nothing available right now").waitFor();
  await call("POST", `/api/requests/${requestId}/return`, data.ana);
  await shared(page);
  await page.locator("button.crate-tile").first().waitFor();
  assert.equal(await page.locator("#available-only").isVisible(), false);
});

test("Available only stays on every visit while something is lent, also from an unchanged saved copy", { timeout: 120_000 }, async () => {
  const data = await seed("Stay", true);
  await lendTent(data);
  const page = await open(data.ben);
  await page.locator("#available-only").waitFor();
  await page.locator(".ak-tabbar").getByRole("button", { name: "Cellar" }).click();
  await page.locator("#available-only").waitFor({ state: "hidden" });
  await shared(page);
  await page.locator("button.crate-tile").first().waitFor();
  await page.waitForTimeout(1500);
  assert.equal(await page.locator("#available-only").isVisible(), true);
  await page.reload();
  await page.locator("button.crate-tile").first().waitFor();
  await page.waitForTimeout(1500);
  assert.equal(await page.locator("#available-only").isVisible(), true);
});

test("the Requests and wanted sheet has Ask the group, which opens the form", { timeout: 90_000 }, async () => {
  const page = await open((await seed("Sheet", true)).ben);
  await page.locator("[data-needs-menu]").click();
  const sheet = page.getByRole("dialog", { name: "Requests and wanted" });
  await sheet.waitFor();
  await sheet.getByRole("button", { name: "Ask the group" }).click();
  await page.getByRole("dialog", { name: "Does anyone have ...?" }).waitFor();
  await page.locator("#wanted-text").fill("a tile cutter");
  await page.locator("#wanted-send").click();
  await page.getByText("Posted to your group").first().waitFor();
});
