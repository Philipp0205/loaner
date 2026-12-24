import assert from "node:assert/strict";
import test from "node:test";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { showInside } from "./show-inside.js";

const loaner = useLoaner();
const day = (plus: number) => new Date(Date.now() + plus * 86_400_000).toISOString().slice(0, 10);

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

test("box gaps filter, remind, and return using the existing loan", { timeout: 180_000 }, async () => {
  const owner = await call("POST", "/api/auth/start", null, { name: "Ana", email: "ana@example.com" });
  const bo = await call("POST", "/api/auth/start", null, { name: "Bo <b>", email: "bo@example.com" });
  const ines = await call("POST", "/api/auth/start", null, { name: "Ines", email: "ines@example.com" });
  const { group } = await call("POST", "/api/groups", owner.token, { name: "Friends" });
  for (const user of [bo, ines]) await call("POST", `/api/invites/${group.inviteCode}/join`, user.token);
  const { box } = await call("POST", "/api/boxes", owner.token, { name: "Camping", lendable: true, groupIds: [group.id] });
  const items = [];
  for (const name of ["Tent", "Mats", "Dishes"]) {
    const { item } = await call("POST", "/api/items", owner.token, { name, lendable: true, groupIds: [group.id] });
    await call("PUT", `/api/items/${item.id}/box`, owner.token, { boxId: box.id });
    items.push(item);
  }
  for (const [item, borrower] of [[items[1], bo], [items[2], ines]]) {
    const { request } = await call("POST", `/api/items/${item.id}/requests`, borrower.token, { from: day(0), until: day(3), message: "" });
    await call("POST", `/api/requests/${request.id}/approve`, owner.token, {});
    await call("POST", `/api/requests/${request.id}/handover`, owner.token, {});
    if (borrower === bo) loaner.db.prepare("UPDATE requests SET handed_over_at = ? WHERE id = ?").run(Date.now() - 7 * 86_400_000, request.id);
  }
  const ctx = await loaner.phone();
  await ctx.addInitScript((token) => localStorage.setItem("loaner_token", token), owner.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await showInside(page);
  assert.equal(await page.locator(".box-open-name").innerText(), "Camping");
  const gap = page.locator(`[data-slot="${items[1].id}"]`);
  assert.equal(await page.locator('[data-box-filter="all"]').innerText(), "All 3");
  assert.equal(await page.locator('[data-box-filter="in"]').innerText(), "In the box 1");
  assert.equal(await page.locator('[data-box-filter="out"]').innerText(), "Lent out 2");
  const summary = await page.locator("[data-box-out-summary]").innerText();
  assert.match(summary, /Bo <b>/);
  assert.match(summary, /Ines/);
  assert.match(summary, /have gear from this box/);
  assert.equal(await gap.locator(".slot-line").innerText(), "with Bo <b> · 7 days");
  assert.equal(await gap.locator(".slot-avatar").innerText(), "B");
  assert.equal(await gap.locator("b").count(), 0, "borrower name is text");
  await page.locator('[data-box-filter="out"]').click();
  assert.equal(await page.locator("[data-slot]:visible").count(), 2);
  await page.locator('[data-box-filter="in"]').click();
  assert.equal(await page.locator("[data-slot]:visible").count(), 1);
  await page.locator('[data-box-filter="all"]').click();
  await gap.locator("[data-slot-photo]").click();
  const sheet = page.locator("[data-gap-sheet]");
  await sheet.waitFor();
  assert.match(await sheet.innerText(), /Mats[\s\S]*With Bo <b> since[\s\S]*7 days/);
  await ctx.setOffline(true);
  await page.waitForFunction(() => (document.querySelector("[data-gap-remind]") as HTMLButtonElement)?.disabled);
  assert.equal(await sheet.locator("[data-gap-return]").isDisabled(), true);
  assert.match(await sheet.locator("[data-gap-offline]").innerText(), /needs a connection/);
  await ctx.setOffline(false);
  await page.waitForFunction(() => !(document.querySelector("[data-gap-remind]") as HTMLButtonElement)?.disabled);
  await sheet.locator("[data-gap-remind]").click();
  await page.getByText("Reminder sent").waitFor();
  await sheet.locator("[data-gap-remind]").click();
  await sheet.getByText("Already reminded today").waitFor();
  await sheet.locator("[data-gap-return]").click();
  await sheet.waitFor({ state: "detached" });
  await page.locator(`[data-slot="${items[1].id}"][data-state="in"]`).waitFor();
  assert.match(await page.locator("[data-box-out-summary]").innerText(), /Ines has gear/);
  const empty = (await call("POST", "/api/boxes", owner.token, { name: "Empty" })).box;
  await page.goto(`${loaner.baseUrl}/app#/box/${empty.id}`);
  await showInside(page);
  assert.equal(await page.locator("[data-box-filter]").count(), 0);
  assert.equal(await page.locator("[data-box-out-summary]").count(), 0);
  await ctx.close();

  const guest = await loaner.phone();
  await guest.addInitScript((token) => localStorage.setItem("loaner_token", token), bo.token);
  await skipWhatsNew(guest);
  const other = await guest.newPage();
  await other.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await showInside(other);
  assert.equal(await other.locator("[data-slot-ask], [data-slot-borrow]").count(), 0, "no per-insert buttons");
  await other.locator(`[data-slot-photo="${items[2].id}"]`).click();
  await other.waitForFunction((id) => location.hash === `#/item/${id}`, items[2].id);
  assert.equal(await other.locator("[data-gap-sheet]").count(), 0);
  await guest.close();
});
