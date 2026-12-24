import assert from "node:assert/strict";
import test from "node:test";
import { useLoaner } from "./harness.js";
import { solidPng } from "./png.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { showInside } from "./show-inside.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown, raw?: Buffer): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (raw) headers["content-type"] = "image/png";
  else if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

test("an owner sees each insert once on the open box, with its photo, and can take it out from the slot", { timeout: 120_000 }, async () => {
  const made = await call("POST", "/api/auth/start", null, { name: "Dora", email: "dora@example.com" });
  const box = (await call("POST", "/api/boxes", made.token, { name: "Camping" })).box;
  const item = (await call("POST", "/api/items", made.token, { name: "Gas stove" })).item;
  await call("POST", `/api/items/${item.id}/photos`, made.token, undefined, solidPng(800, 600, [60, 90, 190]));
  await call("PUT", `/api/items/${item.id}/box`, made.token, { boxId: box.id });

  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await showInside(page);
  await page.locator("[data-slot]").waitFor();

  assert.equal(await page.locator("[data-slot]").count(), 1);
  assert.equal(await page.locator("[data-box-insert]").count(), 0);
  assert.equal(await page.getByText("Gas stove", { exact: true }).count(), 1, "the name appears once");
  assert.equal(await page.locator("[data-slot] img").count(), 1, "the slot has a thumbnail");

  await page.locator("[data-slot] [data-slot-photo]").click();
  await page.locator("[data-in-hand-put-back]").click();
  await page.locator("[data-in-hand]").waitFor({ state: "detached" });
  assert.equal(await page.locator("[data-slot]").count(), 1, "put back keeps it in the box");
  await ctx.close();
});
