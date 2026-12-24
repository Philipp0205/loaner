import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();

async function call(method: string, url: string, token: string, body?: unknown): Promise<any> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** A signed in owner on the closed box page. */
async function setup(name: string, reduced = false): Promise<{ context: BrowserContext; page: Page; id: string }> {
  const made = await fetch(`${loaner.baseUrl}/api/auth/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.com` }) }).then((r) => r.json());
  const token = made.token as string;
  const context = await loaner.phone();
  await context.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(context);
  const box = (await call("POST", "/api/boxes", token, { name: "Camping box", color: "green" })).box;
  await call("POST", "/api/items", token, { name: "Tent", boxId: box.id });
  const page = await context.newPage();
  if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${loaner.baseUrl}/app#/box/${box.id}`);
  await page.locator("[data-crate]").waitFor();
  return { context, page, id: box.id };
}

/** Records the lid on every frame, so the test can look at the flight afterwards. */
const watchLid = (page: Page) => page.evaluate(`(() => {
  window.__lid = [];
  const tick = () => {
    const lid = document.querySelector("[data-lid]");
    if (lid) {
      const slab = lid.querySelector(".lid-slab");
      window.__lid.push({ transform: getComputedStyle(lid).transform, slab: Number(getComputedStyle(slab).opacity), rect: lid.getBoundingClientRect().toJSON() });
    }
    requestAnimationFrame(tick);
  };
  tick();
})()`);

const asideLook = (page: Page) => page.evaluate(() => {
  const aside = document.querySelector("[data-lid-aside]")!;
  const hero = document.querySelector(".box-hero")!;
  const m = new DOMMatrix(getComputedStyle(aside).transform);
  return { ratio: aside.getBoundingClientRect().width / hero.getBoundingClientRect().width, degrees: Math.atan2(m.b, m.a) * 180 / Math.PI, rect: aside.getBoundingClientRect().toJSON() };
});

const tapLid = (page: Page) => page.locator("button[data-lid]").click();
const tapFront = async (page: Page) => {
  const size = (await page.locator("[data-crate]").boundingBox())!;
  await page.locator("[data-crate]").click({ position: { x: size.width * 0.07, y: size.height * 0.6 } });
};

async function assertLiftedOff(page: Page) {
  await page.locator("[data-lid-aside]").waitFor();
  await page.locator(".box-hero [data-inside]").waitFor();
  assert.equal(await page.locator("[data-crate]").count(), 0, "the crate front is gone");
  assert.equal(await page.locator("button[data-lid]").count(), 0, "the closed lid is gone");
  const aside = await asideLook(page);
  assert.ok(Math.abs(aside.ratio - 0.42) < 0.02, `the set aside lid is about 0.42 of the box (${aside.ratio})`);
  assert.ok(Math.abs(Math.abs(aside.degrees) - 7) < 0.6, `tilted about 7 degrees (${aside.degrees})`);
}

for (const how of ["the lid", "the box front"]) {
  test(`Lid lift: tapping ${how} flies the lid off, then the top view shows with the lid set aside behind it`, { timeout: 120_000 }, async () => {
    const { context, page } = await setup(how === "the lid" ? "Lia" : "Ben");
    await watchLid(page);
    await (how === "the lid" ? tapLid(page) : tapFront(page));
    await assertLiftedOff(page);

    const frames: { transform: string; slab: number; rect: { left: number; top: number; width: number; height: number } }[] = await page.evaluate(() => (window as any).__lid);
    const moving = frames.filter((f) => f.transform !== "none" && f.transform !== "matrix(1, 0, 0, 1, 0, 0)" && f.slab > 0.5);
    assert.ok(moving.length >= 5, `a visible moving lid was on screen for several frames (${moving.length})`);
    assert.ok(Math.min(...frames.map((f) => f.rect.top)) < frames[0].rect.top - 20, "the lid rose above its start");

    // No jump: the last flying frame and the set aside lid share a center and a width (the lid's own box is the thin front edge).
    const last = frames[frames.length - 1].rect;
    const aside = (await asideLook(page)).rect;
    assert.ok(Math.abs(last.width - aside.width) < 6, `same width (${last.width} vs ${aside.width})`);
    const cx = (r: { left: number; width: number }) => r.left + r.width / 2;
    const cy = (r: { top: number; height: number }) => r.top + r.height / 2;
    assert.ok(Math.abs(cx(last) - cx(aside)) < 8 && Math.abs(cy(last) - cy(aside)) < 8, `same place (${cx(last)},${cy(last)} vs ${cx(aside)},${cy(aside)})`);
    assert.equal(await page.evaluate(() => document.getAnimations().length === 0 || document.getAnimations().every((a) => a.playState === "finished")), true, "no flight is left running");
    await context.close();
  });
}

test("Lid lift: tapping the set aside lid puts the lid back and shows the closed box again", { timeout: 120_000 }, async () => {
  const { context, page, id } = await setup("Cam");
  await tapLid(page);
  await assertLiftedOff(page);
  await watchLid(page);
  await page.locator("[data-lid-aside]").click();
  await page.locator("[data-crate]").waitFor();
  await page.locator("button[data-lid]").waitFor();
  await page.waitForFunction((h) => location.hash === h, `#/box/${id}`);
  assert.equal(await page.locator("[data-inside]").count(), 0, "no top view");
  assert.equal(await page.locator("[data-lid-aside]").count(), 0, "no set aside lid");
  await page.waitForFunction(() => ((window as any).__lid as { transform: string }[]).some((f) => f.transform !== "none" && f.transform !== "matrix(1, 0, 0, 1, 0, 0)"));
  await page.waitForFunction(() => document.getAnimations().length === 0, undefined, { timeout: 5000 });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("[data-lid]")!).transform), "none", "the lid rests on the box");
  await tapLid(page);
  await assertLiftedOff(page);
  await context.close();
});

test("Lid lift: no Close the lid link; the set aside lid is a focusable button that the keyboard closes", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Kit");
  await tapLid(page);
  await assertLiftedOff(page);
  assert.equal(await page.locator("[data-lid-close]").count(), 0);
  assert.equal(await page.getByText("Close the lid").count(), 0);
  const aside = page.getByRole("button", { name: "Lid, set aside. Tap to put it back on" });
  assert.equal(await aside.count(), 1);
  await aside.focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-crate]").waitFor();
  assert.equal(await page.locator("[data-lid-aside]").count(), 0);
  await context.close();
});

test("Lid lift: Back from the open box closes the lid first", { timeout: 120_000 }, async () => {
  const { context, page, id } = await setup("Bo");
  await tapLid(page);
  await assertLiftedOff(page);
  await page.locator("[data-back]").click();
  await page.locator("[data-crate]").waitFor();
  await page.waitForFunction((h) => location.hash === h, `#/box/${id}`);
  await context.close();
});

test("Lid lift: with reduced motion, opening and closing are instant and nothing flies", { timeout: 120_000 }, async () => {
  const { context, page } = await setup("Rue", true);
  await watchLid(page);
  await tapLid(page);
  await assertLiftedOff(page);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, "no animation ran or is running");
  const frames: { transform: string }[] = await page.evaluate(() => (window as any).__lid);
  assert.ok(frames.every((f) => f.transform === "none"), "the lid never moved");
  await page.locator("[data-lid-aside]").click();
  await page.locator("[data-crate]").waitFor();
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, "closing ran no animation");
  assert.equal(await page.locator("[data-inside]").count(), 0);
  await context.close();
});

test("Lid lift: leaving the box in mid flight, and a direct link to the open route, leave no lid behind", { timeout: 120_000 }, async () => {
  const { context, page, id } = await setup("Ina");
  await tapLid(page);
  await page.evaluate(() => { location.hash = "#/mine"; });
  await page.locator("button.crate-tile").first().waitFor();
  await page.waitForTimeout(800);
  assert.equal(await page.locator("[data-lid], [data-lid-aside]").count(), 0, "no lid on the shelf");
  await page.goto(`${loaner.baseUrl}/app#/box/${id}/open`);
  await page.reload();
  await assertLiftedOff(page);
  await context.close();
});
