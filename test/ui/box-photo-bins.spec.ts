import assert from "node:assert/strict";
import test from "node:test";
import jpeg from "jpeg-js";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { showInside } from "./show-inside.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string | null, body?: unknown, raw?: Buffer): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (raw) headers["content-type"] = "image/jpeg";
  else if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

test("photo bins: a photo insert shows a thumbnail, one without shows the letter placeholder", { timeout: 120_000 }, async () => {
  const made = await call("POST", "/api/auth/start", null, { name: "Bina", email: "bina@example.com" });
  const box = (await call("POST", "/api/boxes", made.token, { name: "Garden" })).box;
  const withPhoto = (await call("POST", "/api/items", made.token, { name: "Spade" })).item;
  const data = Buffer.alloc(600 * 500 * 4, 180);
  await call("PUT", `/api/items/${withPhoto.id}/photo`, made.token, undefined, jpeg.encode({ width: 600, height: 500, data }, 80).data);
  const plain = (await call("POST", "/api/items", made.token, { name: "Rake" })).item;
  for (const item of [withPhoto, plain]) await call("PUT", `/api/items/${item.id}/box`, made.token, { boxId: box.id });

  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  const thumbs: string[] = [];
  page.on("request", (request) => { if (/\/photos\/[^/]+\?thumb=1$/.test(request.url())) thumbs.push(request.url()); });
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  await page.locator("section.cellar-shelf button.crate-tile[data-box]").click();
  await showInside(page);
  await page.locator("[data-slot]").nth(1).waitFor();

  assert.equal(await page.locator("[data-slot]").count(), 2, "two bins");
  const photoBin = page.locator(`[data-slot="${withPhoto.id}"]`);
  await photoBin.locator("img.slot-photo").waitFor();
  assert.equal(await photoBin.locator("[data-slot-placeholder]").count(), 0);
  assert.equal(thumbs.length, 1, `one thumb request: ${thumbs.join(" ")}`);
  const plainBin = page.locator(`[data-slot="${plain.id}"]`);
  assert.equal(await plainBin.locator("img").count(), 0);
  assert.equal((await plainBin.locator("[data-slot-placeholder]").textContent())?.trim(), "R");
  assert.equal(await plainBin.getByText("No photo").count(), 0);
  assert.equal(await page.locator('[data-box-filter="all"]').getAttribute("aria-pressed"), "true");
  await page.locator('[data-box-filter="out"]').click();
  assert.equal(await page.locator("[data-slot]:visible").count(), 0);
  await page.locator('[data-box-filter="in"]').click();
  assert.equal(await page.locator("[data-slot]:visible").count(), 2);
  await ctx.close();
});
