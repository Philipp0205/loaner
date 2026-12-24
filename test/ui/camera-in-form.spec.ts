import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { boxMenu } from "./box-menu.js";
import { solidPng } from "./png.js";
import { skipWhatsNew } from "./whats-new-seen.js";

// Fake-camera flags stay local to this spec, so no other spec's browser changes.
const loaner = useLoaner({}, ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]);

async function call(method: string, url: string, token: string | null, body?: unknown, raw?: Buffer): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (raw) headers["content-type"] = "image/png";
  else if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

const png = (name: string, rgb: [number, number, number]) => ({ name, mimeType: "image/png", buffer: solidPng(60, 40, rgb) });

/** A person with a box that has one insert ("Tool case"), and a plain item "Cordless drill". */
async function seed() {
  const made = await call("POST", "/api/auth/start", null, { name: "Cam", email: "cam@example.com" });
  const token = made.token as string;
  const box = (await call("POST", "/api/boxes", token, { name: "Workshop" })).box;
  const insert = (await call("POST", "/api/items", token, { name: "Tool case", boxId: box.id })).item;
  const drill = (await call("POST", "/api/items", token, { name: "Cordless drill" })).item;
  return { token, box, insert, drill };
}

/** Opens the app signed in, counting live camera tracks across every stream the page opened. */
async function open(token: string, hash: string, init?: () => void): Promise<{ ctx: BrowserContext; page: Page; live: () => Promise<number> }> {
  const ctx = await loaner.phone();
  await ctx.grantPermissions(["camera"], { origin: loaner.baseUrl });
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  if (init) await ctx.addInitScript(init);
  await ctx.addInitScript(() => {
    const w = window as unknown as { __streams: MediaStream[] };
    w.__streams = [];
    const media = navigator.mediaDevices;
    if (!media || !media.getUserMedia) return;
    const real = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints) => {
      const stream = await real(constraints);
      w.__streams.push(stream);
      return stream;
    };
  });
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app${hash}`);
  const live = () => page.evaluate(() => (window as unknown as { __streams: MediaStream[] }).__streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === "live").length);
  return { ctx, page, live };
}

const videoReady = (page: Page) => page.waitForFunction(() => ((document.querySelector("#camera-video") as HTMLVideoElement | null)?.videoWidth ?? 0) > 0);

test("add an item from a box: Take photo keeps the form, the box and the insert", { timeout: 120_000 }, async () => {
  const { token, box, insert } = await seed();
  const { ctx, page } = await open(token, `#/box/${box.id}`);
  await boxMenu(page, "add");
  await page.locator("#item-name").waitFor();
  await page.locator("#item-insert option", { hasText: "Tool case" }).waitFor({ state: "attached" });
  await page.locator("#item-name").fill("Drill bits");
  await page.locator("#item-insert").selectOption({ label: "Tool case" });

  await page.locator("#item-take-photo").click();
  await page.locator("#camera-add").waitFor();
  await videoReady(page);
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-ak-nav"));
  await page.locator("#camera-shutter").click();
  await page.locator("#camera-add").waitFor({ state: "detached" });

  await page.getByText("1 of 6 photos").waitFor();
  assert.equal(await page.locator(".picker-item").count(), 1);
  assert.equal(await page.locator("#item-name").inputValue(), "Drill bits");
  assert.equal(await page.locator("#item-box").inputValue(), box.id);
  assert.equal(await page.locator("#item-insert").inputValue(), insert.id);

  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "Workshop" }).waitFor();
  const { items } = await call("GET", "/api/items/mine", token);
  const made = items.find((item: any) => item.name === "Drill bits");
  assert.equal(made.insertId, insert.id);
  assert.equal(made.photoIds.length, 1);
  await ctx.close();
});

test("edit an item: Take photo adds a photo next to the saved ones", { timeout: 120_000 }, async () => {
  const { token, drill } = await seed();
  await call("POST", `/api/items/${drill.id}/photos`, token, undefined, solidPng(800, 600, [60, 90, 190]));
  const { ctx, page } = await open(token, `#/mine/edit/${drill.id}`);
  await page.getByText("1 of 6 photos").waitFor();
  await page.locator("#item-take-photo").click();
  await videoReady(page);
  await page.locator("#camera-shutter").click();
  await page.getByText("2 of 6 photos").waitFor();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("heading", { level: 1, name: "Cordless drill" }).waitFor();
  assert.equal((await call("GET", `/api/items/${drill.id}`, token)).item.photoIds.length, 2);
  await ctx.close();
});

test("with six photos Take photo is disabled", { timeout: 90_000 }, async () => {
  const { token, drill } = await seed();
  const { ctx, page } = await open(token, `#/mine/edit/${drill.id}`);
  await page.locator("#item-photo").waitFor({ state: "attached" });
  assert.equal(await page.locator("#item-take-photo").isDisabled(), false);
  await page.locator("#item-photo").setInputFiles(Array.from({ length: 6 }, (_, i) => png(`p${i}.png`, [20 * i, 90, 120])));
  await page.getByText("6 of 6 photos").waitFor();
  assert.equal(await page.locator("#item-take-photo").isDisabled(), true);
  await ctx.close();
});

test("closing the overlay with x leaves the form as it was and stops the camera", { timeout: 90_000 }, async () => {
  const { token, drill } = await seed();
  const { ctx, page, live } = await open(token, `#/mine/edit/${drill.id}`);
  await page.locator("#item-name").waitFor();
  await page.locator("#item-note").fill("Keep me");
  await page.locator("#item-take-photo").click();
  await videoReady(page);
  assert.ok((await live()) > 0, "camera is on");
  await page.locator("#camera-close").click();
  await page.locator("#camera-add").waitFor({ state: "detached" });
  assert.equal(await live(), 0, "closing stops the camera");
  assert.equal(await page.locator("#item-name").inputValue(), "Cordless drill");
  assert.equal(await page.locator("#item-note").inputValue(), "Keep me");
  assert.equal(await page.locator(".picker-item").count(), 0);
  assert.equal(new URL(page.url()).hash, `#/mine/edit/${drill.id}`);
  await ctx.close();
});

test("leaving the page while the overlay is open stops the camera and removes it", { timeout: 90_000 }, async () => {
  const { token, drill } = await seed();
  const { ctx, page, live } = await open(token, `#/mine/edit/${drill.id}`);
  await page.locator("#item-take-photo").click();
  await videoReady(page);
  assert.ok((await live()) > 0);
  await page.evaluate(() => { location.hash = "#/mine"; });
  await page.locator("#camera-add").waitFor({ state: "detached" });
  assert.equal(await live(), 0, "the route change stops the tracks");
  await ctx.close();
});

test("with the camera denied the overlay shows the message and the gallery still adds a photo", { timeout: 90_000 }, async () => {
  const { token, drill } = await seed();
  const { ctx, page } = await open(token, `#/mine/edit/${drill.id}`, () => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  await page.locator("#item-take-photo").click();
  await page.locator("#camera-fallback").waitFor();
  assert.match(await page.locator("#camera-fallback").innerText(), /permission/i);
  assert.equal(await page.locator("#camera-shutter").isVisible(), false);
  await page.locator("#camera-gallery").setInputFiles(png("h.png", [90, 90, 90]));
  await page.locator("#camera-add").waitFor({ state: "detached" });
  await page.getByText("1 of 6 photos").waitFor();
  await ctx.close();
});
