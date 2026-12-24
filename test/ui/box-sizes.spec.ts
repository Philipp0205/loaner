import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { addMenu } from "./cellar-menus.js";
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
  return { token: made.token, ctx, page: await ctx.newPage() };
}

const app = (hash: string) => `${loaner.baseUrl}/app${hash}`;
const viewBox = (page: Page) => page.locator(".box-hero .crate-svg").getAttribute("viewBox");

async function fillBox(token: string, boxId: string, names: string[]): Promise<void> {
  for (const name of names) {
    const { item } = await call("POST", "/api/items", token, { name });
    await call("PUT", `/api/items/${item.id}/box`, token, { boxId, expectBoxId: null });
  }
}

const visibleSizes = (scope: any) => scope.locator("[data-size-option]").evaluateAll((els: Element[]) => els.map((e) => e.getAttribute("data-size-option")));
const checkedSize = (scope: any) => scope.locator("[data-size-option]:checked").evaluateAll((els: Element[]) => els.map((e) => e.getAttribute("data-size-option")));

test("Box sizes: the new box form offers three lengths and four cards, default checked, and sends the pick", { timeout: 120_000 }, async () => {
  const { page, ctx } = await person("Mona");
  await page.goto(app("#/mine"));
  const shelf = page.locator("section.cellar-shelf").first();
  await addMenu(page, "New box");
  assert.deepEqual(await shelf.locator("[data-size-length]").evaluateAll((els) => els.map((e) => e.getAttribute("data-size-length"))), ["60x40", "40x30", "30x20"]);
  assert.equal(await shelf.locator("[data-size-option]").count(), 4);
  assert.deepEqual(await checkedSize(shelf), ["60x40x22"]);
  assert.equal(await shelf.locator("[data-size-length]:checked").getAttribute("data-size-length"), "60x40");
  for (const seg of await shelf.locator(".size-seg").all()) assert.ok(((await seg.boundingBox())?.height ?? 0) >= 44, "segments are at least 44px tall");
  assert.match((await shelf.locator(".size-opt", { has: page.locator("[data-size-option=\"60x40x12\"]") }).innerText()), /60 × 40 × 12/);
  for (const key of ["40x30", "30x20", "60x40"]) {
    await shelf.locator(`[data-size-length="${key}"]`).check();
    assert.deepEqual(await visibleSizes(shelf), [12, 17, 22, 32].map((n) => `${key}x${n}`));
  }
  await shelf.locator("[data-size-length=\"30x20\"]").check();
  assert.deepEqual(await checkedSize(shelf), [], "no card is checked on another length");
  assert.match(await shelf.locator("[data-size-current]").innerText(), /^Current: 60 × 40 × 22$/);
  const wide = await shelf.locator("[data-size-option=\"30x20x22\"] + .size-shape").boundingBox();
  await shelf.locator("[data-size-length=\"60x40\"]").check();
  assert.equal(await shelf.locator("[data-size-current]").isVisible(), false, "hint hidden on the chosen length");
  const small = await shelf.locator("[data-size-option=\"60x40x22\"] + .size-shape").boundingBox();
  assert.ok(wide && small && Math.abs(small.width / wide.width - 2) < 0.1, "shapes are drawn in proportion");

  await shelf.locator("[data-box-name]").fill("Small tall");
  await shelf.locator("[data-size-length=\"30x20\"]").check();
  await shelf.locator("[data-size-option=\"30x20x32\"]").check();
  await shelf.getByRole("button", { name: "Create box" }).click();
  await page.getByRole("heading", { level: 1, name: "Small tall" }).waitFor();
  const crate = page.locator(".box-hero [data-crate]");
  assert.equal(await crate.getAttribute("data-size"), "30x20x32");
  const [, , w, h] = ((await viewBox(page)) ?? "").split(" ").map(Number);
  assert.equal(w, 300);
  assert.ok(h > 290 && h < 300, `tall frame ${h}`);
  await boxMenu(page, "edit");
  await page.locator("[data-size-picker]").waitFor();
  assert.deepEqual(await checkedSize(page), ["30x20x32"], "the picker shows the current size");
  assert.equal(await page.locator("[data-size-length]:checked").getAttribute("data-size-length"), "30x20", "and its length");
  await ctx.close();
});


test("Box sizes: front and top view follow the size, bins stay inside, the label button sits on the crate", { timeout: 120_000 }, async () => {
  const { token, page, ctx } = await person("Ana");
  const box = (await call("POST", "/api/boxes", token, { name: "Camping", size: "40x30x12" })).box;
  await fillBox(token, box.id, ["Tent", "Stove", "Lamp"]);
  await page.goto(app(`#/box/${box.id}`));
  await page.locator("[data-crate]").waitFor();
  assert.equal(await viewBox(page), "0 0 300 120.91", "a short crate frame ends under the picture");
  const svg = await page.locator(".box-hero .crate-svg").boundingBox();
  const edit = await page.locator("[data-box-title-edit]").boundingBox();
  assert.ok(svg && edit && edit.x >= svg.x && edit.x + edit.width <= svg.x + svg.width + 0.5, "the label button is inside the crate width");
  assert.ok(edit && svg && edit.y >= svg.y && edit.y + edit.height <= svg.y + svg.height + 0.5, "the label button is inside the crate height");
  await showInside(page);
  const top = page.locator("[data-topdown]");
  assert.equal(await top.getAttribute("data-size"), "40x30x12");
  const frame = await top.boundingBox();
  assert.ok(frame && frame.height >= frame.width * 0.75 - 0.5, `at least the 40:30 footprint, taller when the bins need it (${JSON.stringify(frame)})`);
  for (const slot of await page.locator("[data-slot]").all()) {
    const b = await slot.boundingBox();
    assert.ok(b && frame && b.x >= frame.x && b.y >= frame.y && b.x + b.width <= frame.x + frame.width + 0.5 && b.y + b.height <= frame.y + frame.height + 0.5, "a bin is inside the frame");
  }
  await ctx.close();
});

test("Box sizes: changing the size on the box page saves it and redraws", { timeout: 120_000 }, async () => {
  const { token, page, ctx } = await person("Ben");
  const box = (await call("POST", "/api/boxes", token, { name: "Tools" })).box;
  await page.goto(app(`#/box/${box.id}`));
  const crate = page.locator(".box-hero [data-crate]");
  await crate.waitFor();
  assert.equal(await crate.getAttribute("data-size"), "60x40x22");
  await boxMenu(page, "edit");
  await page.locator(".size-seg", { has: page.locator("[data-size-length=\"30x20\"]") }).click();
  assert.equal(await crate.getAttribute("data-size"), "60x40x22", "switching the length does not change the size");
  assert.equal((await call("GET", `/api/boxes/${box.id}`, token)).box.size, "60x40x22");
  assert.match(await page.locator("[data-size-current]").innerText(), /^Current: 60 × 40 × 22$/);
  assert.deepEqual(await checkedSize(page), []);
  await page.locator(".size-opt", { has: page.locator("[data-size-option=\"30x20x17\"]") }).click();
  await page.locator("[data-save-box]").click();
  await page.waitForFunction(() => document.querySelector(".box-hero [data-crate]")?.getAttribute("data-size") === "30x20x17");
  assert.equal((await call("GET", `/api/boxes/${box.id}`, token)).box.size, "30x20x17");
  await page.locator("[data-save-box]").waitFor({ state: "detached" });
  await boxMenu(page, "edit");
  await page.locator("[data-size-picker]").waitFor();
  assert.deepEqual(await checkedSize(page), ["30x20x17"]);
  assert.equal(await page.locator("[data-size-length]:checked").getAttribute("data-size-length"), "30x20", "the reopened picker shows the saved length");
  await ctx.close();
});

test("Box sizes: a non default top view grows with its bins and the lid sits on the sized crate", { timeout: 120_000 }, async () => {
  const { token, page, ctx } = await person("Dina");
  const box = (await call("POST", "/api/boxes", token, { name: "Narrow", size: "30x20x22" })).box;
  await fillBox(token, box.id, ["Tent", "Stove", "Lamp", "Rope"]);
  await page.goto(app(`#/box/${box.id}`));
  await page.locator("[data-crate]").waitFor();
  const lid = await page.locator("[data-lid]").boundingBox();
  const svg = await page.locator(".box-hero .crate-svg").boundingBox();
  assert.ok(lid && svg && lid.width < svg.width * 0.6, `the lid is as narrow as the crate (${lid?.width} of ${svg?.width})`);
  assert.ok(lid && svg && lid.y >= svg.y && lid.y + lid.height <= svg.y + svg.height * 0.4, "the lid is on the rim");
  await showInside(page);
  const frame = await page.locator("[data-topdown]").boundingBox();
  assert.ok(frame);
  assert.equal(await page.locator("[data-slot]").count(), 4);
  for (const slot of await page.locator("[data-slot]").all()) {
    const m = await slot.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
    assert.ok(m.sh <= m.ch, `slot content fits (${m.sh} > ${m.ch})`);
    const s = await slot.boundingBox();
    const l = await slot.locator(".slot-label").boundingBox();
    assert.ok(s && l && l.y >= s.y - 0.5 && l.y + l.height <= s.y + s.height + 0.5, "the label is inside its slot");
    assert.ok(l && l.y >= frame.y && l.y + l.height <= frame.y + frame.height + 0.5, "the label is inside the frame");
  }
  await ctx.close();
});

test("Box sizes: an existing box keeps the default look", { timeout: 120_000 }, async () => {
  const { token, page, ctx } = await person("Cleo");
  const box = (await call("POST", "/api/boxes", token, { name: "Old box" })).box;
  await fillBox(token, box.id, ["Drill"]);
  await page.goto(app(`#/box/${box.id}`));
  await page.locator("[data-crate]").waitFor();
  assert.equal(await viewBox(page), "0 0 300 210");
  assert.equal(await page.locator(".box-hero .crate-svg g[transform]").count(), 0, "the default is not scaled");
  await showInside(page);
  assert.equal(await page.locator("[data-topdown]").evaluate((el) => el.style.getPropertyValue("--td-ratio")), "", "no ratio on the default top view");
  await ctx.close();
});

test("Box sizes: the current size hint follows the pick when the length tab changes", { timeout: 120_000 }, async () => {
  const { token, page, ctx } = await person("Hana");
  await page.goto(app("#/mine"));
  const shelf = page.locator("section.cellar-shelf").first();
  await addMenu(page, "New box");
  const hint = shelf.locator("[data-size-current]");
  await shelf.locator("[data-size-length=\"40x30\"]").check();
  await shelf.locator("[data-size-option=\"40x30x17\"]").check();
  assert.equal(await hint.isVisible(), false, "hidden on the chosen length");
  await shelf.locator("[data-size-length=\"60x40\"]").check();
  assert.equal(await hint.isVisible(), true);
  assert.equal(await hint.innerText(), "Current: 40 × 30 × 17");
  await shelf.locator("[data-size-length=\"40x30\"]").check();
  assert.equal(await hint.isVisible(), false, "hidden when back on the chosen length");
  assert.deepEqual(await checkedSize(shelf), ["40x30x17"]);
  await shelf.locator("[data-size-option=\"40x30x32\"]").check();
  await shelf.locator("[data-size-length=\"30x20\"]").check();
  assert.equal(await hint.innerText(), "Current: 40 × 30 × 32");
  await shelf.locator("[data-size-length=\"60x40\"]").check();
  assert.equal(await hint.innerText(), "Current: 40 × 30 × 32");
  await shelf.locator("[data-size-option=\"60x40x12\"]").check();
  assert.equal(await hint.isVisible(), false);
  await shelf.locator("[data-size-length=\"30x20\"]").check();
  assert.equal(await hint.innerText(), "Current: 60 × 40 × 12");

  const box = (await call("POST", "/api/boxes", token, { name: "Edit me", size: "40x30x22" })).box;
  await page.goto(app(`#/box/${box.id}`));
  await page.locator("[data-crate]").waitFor();
  await boxMenu(page, "edit");
  const editHint = page.locator("[data-size-current]");
  assert.equal(await editHint.isVisible(), false);
  await page.locator(".size-seg", { has: page.locator("[data-size-length=\"60x40\"]") }).click();
  assert.equal(await editHint.innerText(), "Current: 40 × 30 × 22");
  await page.locator(".size-seg", { has: page.locator("[data-size-length=\"40x30\"]") }).click();
  assert.equal(await editHint.isVisible(), false);
  await ctx.close();
});
