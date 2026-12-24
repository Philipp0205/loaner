import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { boxMenu } from "./box-menu.js";
import { skipWhatsNew } from "./whats-new-seen.js";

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
  return { token: made.token, ctx, page: await ctx.newPage() };
}

const app = (hash: string) => `${loaner.baseUrl}/app${hash}`;

test("Box title: tapping the label edits it in place, Enter saves, no dialog", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Camping box", color: "green" })).box;
  const { page } = ana;
  await page.goto(app(`#/box/${box.id}`));
  const edit = page.locator("[data-box-title-edit]");
  await edit.waitFor();
  assert.equal(await edit.getAttribute("aria-label"), "Rename box Camping box");
  const size = await edit.boundingBox();
  assert.ok(size && size.width >= 44 && size.height >= 44, "touch friendly");
  assert.equal(await page.locator("[data-box-rename]").count(), 0, "the old Rename button is gone");
  assert.equal(await page.locator(".box-page .title-label").count(), 0, "no cream label box on the box page");
  const drawn = await page.locator(".crate-name").boundingBox();

  await edit.click();
  const input = page.locator("input[data-box-name]");
  await input.waitFor();
  assert.equal(await page.locator("[role=dialog]").count(), 0, "no popup");
  assert.equal(await input.evaluate((el) => document.activeElement === el), true, "the field has focus");
  assert.ok((await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 16, "no zoom on phones");
  const look = await input.evaluate((el) => {
    const s = getComputedStyle(el);
    const [name, count] = [".crate-name", ".crate-name + text"].map((sel) => getComputedStyle(document.querySelector(sel)!).visibility);
    return { background: s.backgroundColor, border: s.borderTopWidth, shadow: s.boxShadow, inCrate: Boolean(el.closest("[data-crate]")), name, count };
  });
  assert.deepEqual(look, { background: "rgba(0, 0, 0, 0)", border: "0px", shadow: "none", inCrate: true, name: "hidden", count: "visible" }, "the name itself turns editable, nothing is drawn over the label");
  const field = await input.boundingBox();
  assert.ok(drawn && field, "both boxes measured");
  assert.ok(Math.abs((field.y + field.height / 2) - (drawn.y + drawn.height / 2)) < 3, `the field sits on the drawn name (${JSON.stringify({ drawn, field })})`);
  await input.fill("Garden box");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("[data-box-title]")?.textContent === "Garden box");
  assert.equal(await page.locator("input[data-box-name]").count(), 0, "the field is gone again");
  assert.match((await page.locator(".crate-svg").first().getAttribute("aria-label")) ?? "", /^Garden box Eurobox/);
  assert.equal((await call("GET", `/api/boxes/${box.id}`, ana.token)).box.name, "Garden box");
  await ana.ctx.close();
});

test("Box title: leaving the field saves, Escape cancels, empty or unchanged does nothing", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Tools" })).box;
  const { page } = ana;
  await page.goto(app(`#/box/${box.id}`));
  const edit = page.locator("[data-box-title-edit]");
  const input = page.locator("input[data-box-name]");
  await edit.waitFor();
  await edit.focus();
  await page.keyboard.press("Enter");
  await input.waitFor();

  await input.fill("Nope");
  await page.keyboard.press("Escape");
  await edit.waitFor();
  assert.equal(await page.locator("[data-box-title]").textContent(), "Tools");
  assert.equal(await page.locator(".crate-name").evaluate((el) => getComputedStyle(el).visibility), "visible", "the drawn name is back");

  await edit.click();
  await input.fill("   ");
  await page.keyboard.press("Enter");
  await edit.waitFor();
  assert.equal((await call("GET", `/api/boxes/${box.id}`, ana.token)).box.name, "Tools");

  await edit.click();
  await input.fill("Workshop");
  await page.locator("[data-box-count]").click();
  await page.waitForFunction(() => document.querySelector("[data-box-title]")?.textContent === "Workshop");
  assert.equal((await call("GET", `/api/boxes/${box.id}`, ana.token)).box.name, "Workshop");
  await ana.ctx.close();
});

test("Box title: the QR label row is in the ... sheet", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Tools" })).box;
  const { page } = ana;
  await page.goto(app(`#/box/${box.id}`));
  await boxMenu(page, "qr");
  const label = page.locator("[data-label-sheet]");
  await label.waitFor();
  assert.ok(await label.locator(".label-qr svg path").count(), "the QR is drawn");
  await page.keyboard.press("Escape");
  await label.waitFor({ state: "detached" });
  await ana.ctx.close();
});


test("Box title: a borrower of a shared box gets no edit button", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const ben = await person("Ben");
  const { group } = await call("POST", "/api/groups", ana.token, { name: "Flat" });
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben.token);
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Shared box", lendable: true, groupIds: [group.id] })).box;
  await ben.page.goto(app(`#/box/${box.id}`));
  await ben.page.locator("[data-crate]").waitFor();
  assert.equal(await ben.page.locator("[data-box-title-edit]").count(), 0);
  assert.equal(await ben.page.locator(".box-page .title-label").count(), 0, "no cream label box on the box page");
  assert.equal(await ben.page.locator("[data-box-title]").textContent(), "Shared box");
  for (const who of [ana, ben]) await who.ctx.close();
});
