import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { showInside } from "./show-inside.js";
import { boxMenu } from "./box-menu.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

async function person(name: string): Promise<{ token: string; ctx: BrowserContext; page: Page }> {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  return { token: made.token, ctx, page };
}

const day = (plus: number) => new Date(Date.now() + plus * 86_400_000).toISOString().slice(0, 10);

test("Open box: Ben borrows Ana's whole box, Ana approves, hands over and gets it back, and the inserts show lent and then free", { timeout: 180_000 }, async () => {
  const ana = await person("Ana");
  const ben = await person("Ben");
  const jonas = await person("Jonas");
  const { group } = await call("POST", "/api/groups", ana.token, { name: "Flat" });
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben.token);
  await call("POST", `/api/invites/${group.inviteCode}/join`, jonas.token);
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Camping <i>box</i>", color: "green", lendable: true, groupIds: [group.id] })).box;
  const make = async (name: string, lendable: boolean) => {
    const id = (await call("POST", "/api/items", ana.token, { name, lendable, groupIds: lendable ? [group.id] : [] })).item.id as string;
    await call("PUT", `/api/items/${id}/box`, ana.token, { boxId: box.id });
    return id;
  };
  await make("Zelt", true);
  await make("Lampe", true);
  const kocher = await make("Kocher", true);
  await make("Tagebuch", false);
  // Kocher is out with Jonas right now.
  const loan = (await call("POST", `/api/items/${kocher}/requests`, jonas.token, { from: day(0), until: day(3), message: "" })).request;
  await call("POST", `/api/requests/${loan.id}/approve`, ana.token, {});
  await call("POST", `/api/requests/${loan.id}/handover`, ana.token, {});

  // Ben sees the crate, two inserts in, one out, and no private insert.
  await ben.page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await ben.page.getByRole("heading", { level: 1, name: "Camping <i>box</i>" }).waitFor();
  const slots = ben.page.locator("[data-slot]");
  assert.equal(await slots.count(), 0, "the inside waits for the lid");
  await showInside(ben.page);
  await slots.first().waitFor();
  assert.deepEqual((await slots.locator(".slot-name").allTextContents()).sort(), ["Kocher", "Lampe", "Zelt"]);
  assert.equal(await ben.page.locator("[data-slot][data-state='out']").locator(".slot-line").innerText(), "with Jonas \u00b7 today");
  assert.equal(await ben.page.locator("[data-slot][data-state='out'] button").innerText(), "Ask");
  assert.equal(await ben.page.locator("[data-slot][data-state='in'] button").first().innerText(), "Borrow");
  assert.ok(!(await ben.page.locator("main").innerText()).includes("Tagebuch"), "the private insert is hidden");
  const shown = await ben.page.locator("main").innerText();
  assert.ok(!/\bnull\b|\bundefined\b/.test(shown), "the page never prints null or undefined");
  assert.match(await ben.page.locator("[data-box-count]").innerText(), /3 inserts, 2 in the box/);
  assert.match(await ben.page.locator("[data-bar]").innerText(), /Free[\s\S]*2 of 3 inserts in/);

  // Whole box: the sheet names what stays behind.
  await ben.page.getByRole("button", { name: "Borrow whole box" }).click();
  await ben.page.locator("[data-sheet-behind]").waitFor();
  assert.equal(await ben.page.locator("[data-sheet-behind]").innerText(), "Kocher is out and stays behind");
  assert.match(await ben.page.locator("[data-sheet-included]").innerText(), /Lampe, Zelt|Zelt, Lampe/);
  await ben.page.locator("#box-message").fill("Weekend trip");
  await ben.page.locator("[data-send-box]").click();
  await ben.page.getByText("Request sent").waitFor();
  await ben.page.locator("#box-request-form").waitFor({ state: "detached" });
  await ben.page.goto(`${loaner.baseUrl}/app#/requests`);
  const mine = ben.page.locator("article[data-box-request]");
  await mine.waitFor();
  assert.match(await mine.innerText(), /Camping <i>box<\/i>, 2 inserts/);
  assert.equal(await mine.locator("[data-box-chip]").getAttribute("data-box-chip"), "green");

  // Ana approves, hands over and takes it back, each on the one box card.
  await ana.page.goto(`${loaner.baseUrl}/app#/requests`);
  const card = ana.page.locator("article[data-box-request]");
  await card.waitFor();
  assert.equal(await ana.page.locator("article[data-box-request]").count(), 1, "one card, not one per insert");
  await card.getByRole("button", { name: "Approve" }).click();
  await card.getByRole("button", { name: "Handed over" }).click();
  await ana.page.locator("article[data-box-request][data-status='lent']").getByRole("button", { name: "Returned" }).waitFor();

  // While it is out, Ben's box page shows every insert out, and the loan is in the box history.
  await ben.page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await showInside(ben.page);
  await ben.page.locator("[data-slot][data-state='out']").first().waitFor();
  const lines = await ben.page.locator("[data-slot] .slot-line").allTextContents();
  assert.deepEqual(lines.sort(), ["with Ben \u00b7 today", "with Ben \u00b7 today", "with Jonas \u00b7 today"]);
  await boxMenu(ben.page, "history");
  await ben.page.locator("[data-box-history-row]").waitFor();
  assert.equal(await ben.page.locator("[data-box-history-row]").count(), 1, "the loan is in the box history");

  await ana.page.locator("article[data-box-request][data-status='lent']").getByRole("button", { name: "Returned" }).click();
  await ana.page.locator("article[data-box-request][data-status='returned']").waitFor();

  await ben.page.reload();
  await showInside(ben.page);
  await ben.page.locator("[data-slot][data-state='in']").first().waitFor();
  assert.deepEqual((await ben.page.locator("[data-slot][data-state='in'] .slot-name").allTextContents()).sort(), ["Lampe", "Zelt"]);
  await boxMenu(ben.page, "history");
  await ben.page.locator("[data-box-history]").waitFor();
  assert.match(await ben.page.locator("[data-box-history]").innerText(), /Ben[\s\S]*Returned/);

  // Ana sees the private insert tagged and no sticky bar.
  await ana.page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await showInside(ana.page);
  await ana.page.locator("[data-slot-private]").waitFor();
  assert.equal(await ana.page.locator("[data-borrow-box]").count(), 0);
  await ana.ctx.close();
  await ben.ctx.close();
  await jonas.ctx.close();
});
