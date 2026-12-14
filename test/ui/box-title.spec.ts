import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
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

async function person(name: string): Promise<{ token: string; ctx: BrowserContext; page: Page }> {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  return { token: made.token, ctx, page: await ctx.newPage() };
}

const app = (hash: string) => `${loaner.baseUrl}/app${hash}`;

test("Box title: the owner renames from the crate label, and QR label lives in the dialog (twice in a row)", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Camping box", color: "green" })).box;
  const { page } = ana;
  await page.goto(app(`#/box/${box.id}`));
  const edit = page.locator("[data-box-title-edit]");
  await edit.waitFor();
  assert.equal(await edit.getAttribute("aria-label"), "Rename box Camping box, or open its QR label");
  const size = await edit.boundingBox();
  assert.ok(size && size.width >= 44 && size.height >= 44, "touch friendly");
  assert.equal(await page.locator("[data-box-rename]").count(), 0, "the old Rename button is gone");
  assert.equal(await page.locator(".box-page [data-box-label]").count(), 0, "the old QR button is gone");
  assert.equal(await page.locator(".title-label h1").count(), 0, "no visible title block");
  assert.equal(await page.locator(".box-page .title-label").count(), 0, "no cream label box on the box page");

  await edit.click();
  const sheet = page.locator("[data-rename-sheet]");
  await sheet.waitFor();
  assert.equal(await sheet.getAttribute("role"), "dialog");
  assert.equal(await sheet.getByRole("heading", { name: "Rename box" }).count(), 1);
  assert.equal(await sheet.locator("[data-box-label]").innerText(), "QR label");
  await sheet.locator("[data-box-name]").fill("Garden box");
  await sheet.getByRole("button", { name: "Save" }).click();
  await sheet.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.querySelector("[data-box-title]")?.textContent === "Garden box");
  assert.match((await page.locator(".crate-svg").first().getAttribute("aria-label")) ?? "", /^Garden box Eurobox/);
  assert.equal(await page.locator("[data-box-title]").evaluate((el) => el.classList.contains("sr-only")), true);
  assert.equal((await call("GET", `/api/boxes/${box.id}`, ana.token)).box.name, "Garden box");

  // QR label from the dialog, two times in a row.
  for (let round = 0; round < 2; round += 1) {
    await page.locator("[data-box-title-edit]").click();
    await page.locator("[data-rename-sheet] [data-box-label]").click();
    const label = page.locator("[data-label-sheet]");
    await label.waitFor();
    assert.ok(await label.locator(".label-qr svg path").count(), "the QR is drawn");
    assert.match(await label.locator("[data-label-code]").innerText(), /^Code: /);
    await page.locator("[data-rename-sheet]").waitFor({ state: "detached" });
    await page.keyboard.press("Escape");
    await label.waitFor({ state: "detached" });
    assert.match(page.url(), new RegExp(`#/box/${box.id}$`));
  }
  await ana.ctx.close();
});

test("Box title: cancel closes the sheet, and the keyboard opens it", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Tools" })).box;
  const { page } = ana;
  await page.goto(app(`#/box/${box.id}`));
  await page.locator("[data-box-title-edit]").waitFor();
  await page.locator("[data-box-title-edit]").focus();
  await page.keyboard.press("Enter");
  const sheet = page.locator("[data-rename-sheet]");
  await sheet.waitFor();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.equal(await page.locator("[data-box-title]").textContent(), "Tools");
  await ana.ctx.close();
});

test("Box title: an empty or too long name shows the error and keeps the sheet open", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Tools" })).box;
  const { page } = ana;
  await page.goto(app(`#/box/${box.id}`));
  await page.locator("[data-box-title-edit]").click();
  const sheet = page.locator("[data-rename-sheet]");
  await sheet.waitFor();
  const input = sheet.locator("[data-box-name]");
  // The form is not stopped by the browser, so the server answers: skip native validation and the 40 char cap.
  await sheet.locator("form").evaluate((form) => form.setAttribute("novalidate", ""));
  await input.evaluate((el) => el.removeAttribute("maxlength"));
  for (const name of ["", "x".repeat(41)]) {
    await input.fill(name);
    await sheet.getByRole("button", { name: "Save" }).click();
    await sheet.locator(".error-text").filter({ hasText: /\S/ }).waitFor();
    assert.ok(await sheet.isVisible(), "the sheet stays open");
  }
  assert.equal((await call("GET", `/api/boxes/${box.id}`, ana.token)).box.name, "Tools");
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
