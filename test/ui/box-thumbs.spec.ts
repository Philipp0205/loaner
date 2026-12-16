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

/** A flat 1200x1000 JPEG. */
function bigJpeg(): Buffer {
  const data = Buffer.alloc(1200 * 1000 * 4, 180);
  return jpeg.encode({ width: 1200, height: 1000, data }, 80).data;
}

test("the owner opens a box from the Cellar and its insert tiles load thumbnails only", { timeout: 120_000 }, async () => {
  const made = await call("POST", "/api/auth/start", null, { name: "Tilda", email: "tilda@example.com" });
  const box = (await call("POST", "/api/boxes", made.token, { name: "Camping" })).box;
  for (const name of ["Tent", "Stove", "Lamp"]) {
    const item = (await call("POST", "/api/items", made.token, { name })).item;
    await call("PUT", `/api/items/${item.id}/photo`, made.token, undefined, bigJpeg());
    await call("PUT", `/api/items/${item.id}/box`, made.token, { boxId: box.id });
  }
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/mine`);
  const crate = page.locator("section.cellar-shelf button.crate-tile[data-box]");
  await crate.waitFor();

  const photoUrls: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/items\/[^/]+\/photos?(\/|\?|$)/.test(request.url())) photoUrls.push(request.url());
  });
  await crate.click();
  await showInside(page);
  await page.locator("[data-slot]").nth(2).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("[data-slot] img.photo")].every((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0));

  const tilePhotos = photoUrls.filter((url) => url.includes("/photos/"));
  assert.equal(tilePhotos.length, 3, "one photo request per insert tile");
  assert.ok(tilePhotos.every((url) => url.endsWith("?thumb=1")), `every tile asks for the thumbnail: ${tilePhotos.join(" ")}`);
  assert.equal(photoUrls.filter((url) => !url.includes("thumb=1")).length, 0, "no full size photo was requested");
  await ctx.close();
});
