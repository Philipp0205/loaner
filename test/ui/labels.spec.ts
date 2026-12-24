import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { addMenu, shelfMenu } from "./cellar-menus.js";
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

type Who = { token: string; ctx: BrowserContext; page: Page };

async function person(name: string, init?: () => void): Promise<Who> {
  const made = await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` });
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), made.token);
  if (init) await ctx.addInitScript(init);
  await skipWhatsNew(ctx);
  return { token: made.token, ctx, page: await ctx.newPage() };
}

/** Ana owns a lendable Camping box with two inserts, shared with Flat. Ben is in Flat. Cleo is in no group. */
async function world(init?: () => void) {
  const ana = await person("Ana", init);
  const ben = await person("Ben", init);
  const cleo = await person("Cleo", init);
  const { group } = await call("POST", "/api/groups", ana.token, { name: "Flat" });
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben.token);
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Camping box", color: "green", lendable: true, groupIds: [group.id] })).box;
  for (const name of ["Zelt", "Lampe"]) {
    const id = (await call("POST", "/api/items", ana.token, { name, lendable: true, groupIds: [group.id] })).item.id as string;
    await call("PUT", `/api/items/${id}/box`, ana.token, { boxId: box.id });
  }
  const { label } = await call("GET", `/api/boxes/${box.id}/label`, ana.token);
  return { ana, ben, cleo, group, box, label: label as { token: string; code: string; url: string } };
}

const app = (hash: string) => `${loaner.baseUrl}/app${hash}`;

test("Owner opens the QR label on a box, sees the code, prints a new one, and the old link stops working", { timeout: 120_000 }, async () => {
  const w = await world();
  const { page } = w.ana;
  const asked: string[] = [];
  page.on("dialog", (dialog) => asked.push(dialog.message()));
  await page.goto(app(`#/box/${w.box.id}`));
  await boxMenu(page, "qr");
  const sheet = page.locator("[data-label-sheet]");
  await sheet.waitFor();
  assert.equal(await sheet.locator("[data-label-code]").innerText(), `Code: ${w.label.code}`);
  assert.equal(await sheet.locator(".label-qr").getAttribute("data-token"), w.label.token);
  assert.ok(await sheet.locator(".label-qr svg path").count(), "the QR is drawn");
  assert.ok(await sheet.getByRole("button", { name: "Print" }).isVisible());

  await sheet.locator("[data-label-new]").click();
  await page.waitForFunction((old) => document.querySelector("[data-label-code]")?.textContent !== `Code: ${old}`, w.label.code);
  assert.match(asked.join(" "), /old sticker .*stops working/);
  const fresh = (await call("GET", `/api/boxes/${w.box.id}/label`, w.ana.token)).label;
  assert.notEqual(fresh.token, w.label.token);
  assert.equal(await sheet.locator("[data-label-code]").innerText(), `Code: ${fresh.code}`);
  assert.equal(await sheet.locator(".label-qr").getAttribute("data-token"), fresh.token);

  // The old sticker: a plain dead end with a link to Scan. The new one opens the box.
  await page.goto(app(`#/b/${w.label.token}`));
  await page.reload();
  const dead = page.locator("[data-dead-label]");
  await dead.waitFor();
  assert.equal((await dead.locator("h1").innerText()).trim(), "This label does not work any more or is not shared with you");
  await dead.locator("[data-dead-scan]").click();
  await page.locator("[data-scan-page]").waitFor();

  await page.goto(app(`#/b/${fresh.token}`));
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Camping box" }).waitFor();
  assert.match(page.url(), new RegExp(`#/box/${w.box.id}$`));

  // A member sees the box through the new label, a person outside the group sees the dead end.
  await w.ben.page.goto(app(`#/b/${fresh.token}`));
  await w.ben.page.getByRole("heading", { level: 1, name: "Camping box" }).waitFor();
  await w.cleo.page.goto(app(`#/b/${fresh.token}`));
  await w.cleo.page.locator("[data-dead-label]").waitFor();
  for (const who of [w.ana, w.ben, w.cleo]) await who.ctx.close();
});

test("Print labels: one sticker per ticked box with an svg QR, and an A4 print layout of 2 by 4", { timeout: 120_000 }, async () => {
  const ana = await person("Ana", () => {
    (window as any).__prints = 0;
    window.print = () => { (window as any).__prints += 1; };
  });
  const names = Array.from({ length: 11 }, (_, i) => `Box ${i + 1}`);
  const ids: string[] = [];
  for (const name of names) ids.push((await call("POST", "/api/boxes", ana.token, { name, color: ["gray", "blue", "red"][ids.length % 3] })).box.id);
  const { page } = ana;
  await page.goto(app("#/mine"));
  await shelfMenu(page, "My shelf", "Print labels");
  await page.locator("[data-sticker]").first().waitFor();
  assert.equal(await page.locator("[data-sticker]").count(), 11, "all ticked by default");
  assert.equal(await page.locator("[data-sticker-page]").count(), 2, "eight to a page");
  assert.equal(await page.locator("[data-sticker] .sticker-qr svg path").count(), 11);
  const first = page.locator("[data-sticker]").first();
  assert.match(await first.locator("[data-sticker-code]").innerText(), /^[23456789A-HJKMNP-Z]{6}$/);
  assert.equal(await first.locator(".sticker-name").innerText(), "Box 1");
  assert.equal(await page.locator("[data-sticker-sheet]").getByText("Boxophil").count(), 0, "no brand text on the stickers");
  assert.equal(await first.locator(".sticker-brand").count(), 0);
  assert.equal(await first.locator("[data-emoji]").count(), 0, "no big emoji without an emoji");
  assert.equal(await first.locator(".sticker-qr .qr-emoji").count(), 0, "no mark in the QR");
  assert.ok(await first.locator(".sticker-chip").count(), "a crate color chip");
  assert.equal(await page.locator("[data-label-count]").innerText(), "11 stickers");

  await page.locator("[data-label-tick]").nth(1).uncheck();
  await page.waitForFunction(() => document.querySelectorAll("[data-sticker]").length === 10);
  assert.ok(!(await page.locator("[data-sticker] .sticker-name").allInnerTexts()).includes("Box 2"));
  await page.locator("[data-tick-none]").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-sticker]").length === 0);
  assert.equal(await page.locator("[data-print-sheet]").isDisabled(), true);
  await page.locator("[data-tick-all]").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-sticker]").length === 11);

  await page.locator("[data-print-sheet]").click();
  assert.equal(await page.evaluate(() => (window as any).__prints), 1, "Print calls window.print()");

  // Paper: A4 with no margin, a 2 by 4 grid of 105 x 74.25 mm stickers with a 50 mm QR, and no app chrome.
  await page.emulateMedia({ media: "print" });
  const layout = await page.evaluate(() => {
    const px = 96 / 25.4;
    const grid = document.querySelector("[data-sticker-page]")!;
    const origin = grid.getBoundingClientRect();
    const stickers = [...grid.querySelectorAll<HTMLElement>("[data-sticker]")];
    const rects = stickers.map((el) => el.getBoundingClientRect());
    const qr = stickers[0].querySelector(".sticker-qr")!.getBoundingClientRect();
    const pageRules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText).filter((text) => text.startsWith("@page"));
    const overflow = stickers.some((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    return {
      count: stickers.length,
      perPage: grid.querySelectorAll("[data-sticker]").length,
      lefts: [...new Set(rects.map((r) => Math.round(((r.left - origin.left) / px) * 100) / 100))],
      tops: [...new Set(rects.map((r) => Math.round(((r.top - origin.top) / px) * 100) / 100))],
      gridWidth: origin.width / px,
      gridHeight: origin.height / px,
      width: rects[0].width / px,
      height: rects[0].height / px,
      qr: qr.width / px,
      qrHeight: qr.height / px,
      overflow,
      namePt: (parseFloat(getComputedStyle(stickers[0].querySelector(".sticker-name")!).fontSize) * 72) / 96,
      codePt: (parseFloat(getComputedStyle(stickers[0].querySelector(".sticker-code")!).fontSize) * 72) / 96,
      codeWeight: getComputedStyle(stickers[0].querySelector(".sticker-code")!).fontWeight,
      pageRules,
      tabbar: [...document.querySelectorAll("nav.ak-tabbar")].some((el) => getComputedStyle(el).display !== "none"),
      controls: [...document.querySelectorAll("#root .no-print")].some((el) => getComputedStyle(el).display !== "none"),
    };
  });
  const near = (a: number, b: number) => Math.abs(a - b) < 0.6;
  assert.equal(layout.count, 8);
  assert.equal(layout.perPage, 8, "8 per page");
  assert.ok(layout.lefts.length === 2 && near(layout.lefts[0], 0) && near(layout.lefts[1], 105), layout.lefts.join());
  assert.ok(layout.tops.length === 4 && [0, 74.25, 148.5, 222.75].every((t, i) => near(layout.tops[i], t)), layout.tops.join());
  assert.ok(near(layout.gridWidth, 210) && near(layout.gridHeight, 297), `${layout.gridWidth} x ${layout.gridHeight} mm grid`);
  assert.ok(near(layout.width, 105) && near(layout.height, 74.25), `${layout.width} x ${layout.height} mm`);
  assert.ok(near(layout.qr, layout.qrHeight) && layout.qr >= 48 && layout.qr <= 52, `${layout.qr} mm QR`);
  assert.ok(layout.namePt >= 21.99 && layout.namePt > layout.codePt, `name ${layout.namePt}pt, code ${layout.codePt}pt`);
  assert.ok(layout.codePt >= 8 && layout.codePt <= 10, `code ${layout.codePt}pt`);
  assert.equal(layout.codeWeight, "400", "the code is regular weight");
  assert.equal(layout.overflow, false, "nothing spills out of a sticker");
  assert.ok(layout.pageRules.some((text) => /size:\s*A4/i.test(text) && /margin:\s*0(mm|px)?\s*;/.test(text)), layout.pageRules.join());
  assert.equal(layout.tabbar, false, "the tab bar is hidden when printing");
  assert.equal(layout.controls, false, "the buttons are hidden when printing");

  // The real PDF: 11 boxes are 2 pages (8 + 3), with no blank page between or after.
  const pdf = (await page.pdf({ format: "A4", preferCSSPageSize: true })).toString("latin1");
  assert.equal((pdf.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length, 2, "two A4 pages");
  await ana.ctx.close();

  // One box from its own page: only that sticker.
  const one = await person("Olga");
  const boxId = (await call("POST", "/api/boxes", one.token, { name: "Solo" })).box.id;
  await call("POST", "/api/boxes", one.token, { name: "Other" });
  await one.page.goto(app(`#/box/${boxId}`));
  await boxMenu(one.page, "qr");
  await one.page.locator("[data-label-print]").click();
  await one.page.locator("[data-sticker]").first().waitFor();
  assert.deepEqual(await one.page.locator("[data-sticker] .sticker-name").allInnerTexts(), ["Solo"]);
  assert.match(one.page.url(), new RegExp(`#/labels/${boxId}$`));
  await one.ctx.close();
});

test("Box emoji: set in the new box form and on the box page, it shows big above the plain QR on the label sheet and big on the sticker, with no Boxophil text", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const { page } = ana;
  await page.goto(app("#/mine"));
  await addMenu(page, "New box");
  const form = page.locator("[data-box-form]");
  await form.locator("[data-box-name]").fill("Camping");
  const field = form.locator("[data-emoji-input]");
  await field.fill("\u{1F3D5}\uFE0F\u{1F9F0}");
  assert.equal(await field.inputValue(), "\u{1F3D5}\uFE0F", "only the first emoji is kept");
  await form.getByRole("button", { name: "Create box" }).click();
  await page.getByRole("heading", { level: 1, name: "Camping" }).waitFor();
  const made = (await call("GET", "/api/cellar", ana.token)).shelves.flatMap((shelf: any) => shelf.boxes).find((box: any) => box.name === "Camping");
  assert.equal(made.emoji, "\u{1F3D5}\uFE0F");

  // Edit it on the box page, then read the label sheet.
  await page.goto(app(`#/box/${made.id}`));
  await boxMenu(page, "edit");
  const edit = page.locator("[data-emoji-input]");
  await edit.fill("\u{1F9F0}");
  await page.locator("[data-save-box]").click();
  await page.waitForFunction(async (id) => (await (await fetch(`/api/boxes/${id}`, { headers: { authorization: `Bearer ${localStorage.getItem("loaner_token")}` } })).json()).box.emoji === "\u{1F9F0}", made.id);
  await page.reload();
  await boxMenu(page, "qr");
  const sheet = page.locator("[data-label-sheet]");
  await sheet.waitFor();
  assert.equal(await sheet.locator(".label-emoji").innerText(), "\u{1F9F0}");
  assert.equal(await sheet.locator(".label-qr svg text, .label-qr .qr-cover, .label-qr .qr-emoji").count(), 0, "the QR is plain");
  const order = await sheet.locator(".label-emoji").evaluate((el) => {
    const qr = document.querySelector(".label-qr svg")!.getBoundingClientRect();
    const emoji = el.getBoundingClientRect();
    return { above: emoji.bottom <= qr.top + 1, height: emoji.height };
  });
  assert.ok(order.above, "the emoji is above the QR");
  assert.ok(order.height >= 60, `the emoji is big (${order.height}px)`);
  assert.match(await sheet.locator(".label-emoji").evaluate((el) => getComputedStyle(el).fontFamily), /Apple Color Emoji.*Segoe UI Emoji.*Noto Color Emoji/);
  assert.equal(await sheet.getByText("Boxophil").count(), 0);

  await sheet.locator("[data-label-print]").click();
  await page.locator("[data-sticker]").first().waitFor();
  const sticker = page.locator("[data-sticker]").first();
  assert.equal(await sticker.locator(".sticker-emoji").innerText(), "\u{1F9F0}");
  assert.equal(await sticker.locator(".sticker-qr svg text, .sticker-qr .qr-cover, .sticker-qr .qr-emoji").count(), 0, "nothing inside the QR");
  const place = await sticker.evaluate((el) => {
    const emoji = el.querySelector(".sticker-emoji")!.getBoundingClientRect();
    const name = el.querySelector(".sticker-name")!.getBoundingClientRect();
    const qr = el.querySelector(".sticker-qr")!.getBoundingClientRect();
    return { aboveName: emoji.bottom <= name.top + 1, rightOfQr: emoji.left >= qr.right - 1 };
  });
  assert.ok(place.aboveName && place.rightOfQr, "the emoji tops the text column, above the name");
  assert.equal(await page.locator("[data-sticker-sheet]").getByText("Boxophil").count(), 0);
  assert.ok(!(await sticker.innerText()).includes("Boxophil"));

  // Clearing the emoji takes the big emoji away again.
  await call("PATCH", `/api/boxes/${made.id}`, ana.token, { emoji: null });
  await page.reload();
  await page.locator("[data-sticker]").first().waitFor();
  assert.equal(await page.locator("[data-sticker] .sticker-emoji").count(), 0);
  await ana.ctx.close();
});

test("Print labels: the big emoji is at least 25 mm tall and inside the sticker, and a long name with an emoji does not overflow", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const boxes = [
    { name: "Tools", emoji: "\u{1F9F0}" },
    { name: "Camping box", emoji: "\u{1F3D5}\uFE0F" },
    { name: "Winter Christmas decorations box", emoji: "\u{1F384}" },
    { name: "Weihnachtsdekoration", emoji: "\u{1F384}" },
    { name: "Gartenmoebel Auflagen Sommer Winter", emoji: "\u{1F333}" },
    { name: "Flags", emoji: "\u{1F1E9}\u{1F1EA}" },
    { name: "No emoji box" },
  ];
  for (const box of boxes) await call("POST", "/api/boxes", ana.token, { ...box, color: "red" });
  await ana.page.goto(app("#/labels"));
  await ana.page.locator("[data-sticker]").nth(boxes.length - 1).waitFor();
  await ana.page.emulateMedia({ media: "print" });
  await ana.page.evaluate(() => document.fonts.ready);
  await ana.page.waitForTimeout(300);
  const rows = await ana.page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-sticker]")].map((sticker) => {
    const box = sticker.getBoundingClientRect();
    const pad = (5 * 96) / 25.4;
    const emoji = sticker.querySelector(".sticker-emoji")?.getBoundingClientRect() ?? null;
    const parts = [".sticker-emoji", ".sticker-name", ".sticker-code", ".sticker-foot"].map((selector) => sticker.querySelector(selector)?.getBoundingClientRect() ?? null).filter((r) => r) as DOMRect[];
    const name = sticker.querySelector<HTMLElement>(".sticker-name")!;
    return {
      name: name.textContent,
      emojiHeight: emoji?.height ?? null,
      emojiInside: !emoji || (emoji.left >= box.left - 0.5 && emoji.right <= box.right + 0.5 && emoji.top >= box.top - 0.5 && emoji.bottom <= box.bottom + 0.5),
      partsInside: parts.every((r) => r.top >= box.top + pad - 1 && r.bottom <= box.bottom - pad + 1 && r.right <= box.right - pad + 1),
      overflow: sticker.scrollHeight > sticker.clientHeight + 1 || sticker.scrollWidth > sticker.clientWidth + 1,
      nameClipped: name.scrollHeight > name.clientHeight + 1,
      family: emoji ? getComputedStyle(sticker.querySelector(".sticker-emoji")!).fontFamily : "",
    };
  }));
  assert.equal(rows.length, boxes.length);
  const mm = (96 / 25.4) * 25;
  for (const row of rows) {
    if (row.name === "No emoji box") {
      assert.equal(row.emojiHeight, null, "no emoji element without an emoji");
    } else {
      assert.ok(row.emojiHeight! >= mm - 0.5, `${row.name}: emoji ${row.emojiHeight}px, needs ${mm}px`);
      assert.ok(row.emojiInside, `${row.name}: emoji inside the sticker`);
      assert.match(row.family, /Apple Color Emoji.*Segoe UI Emoji.*Noto Color Emoji/);
    }
    assert.ok(row.partsInside, `${row.name}: all parts inside the 5 mm padding`);
    assert.equal(row.overflow, false, `${row.name}: nothing overflows`);
    assert.equal(row.nameClipped, false, `${row.name}: the name is not cut off`);
  }
  await ana.ctx.close();
});

test("Print labels: no title word is broken in print, long words shrink instead", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const names = ["Christmas", "Gartenmöbel Auflagen Box", "Weihnachtsdeko"];
  for (const name of names) await call("POST", "/api/boxes", ana.token, { name, color: "blue" });
  await ana.page.goto(app("#/labels"));
  await ana.page.locator("[data-sticker]").nth(2).waitFor();
  await ana.page.emulateMedia({ media: "print" });
  await ana.page.evaluate(() => document.fonts.ready);
  const result = await ana.page.evaluate(() => [...document.querySelectorAll(".sticker-name")].map((el) => {
    const text = el.firstChild as Text;
    const words = [...text.data.matchAll(/\S+/g)];
    const pieces = words.map((m) => {
      const range = document.createRange();
      range.setStart(text, m.index!);
      range.setEnd(text, m.index! + m[0].length);
      return range.getClientRects().length;
    });
    return { text: text.data, pieces, pt: (parseFloat(getComputedStyle(el).fontSize) * 72) / 96 };
  }));
  for (const row of result) assert.ok(row.pieces.every((n) => n === 1), `${row.text} has a broken word: ${row.pieces.join()} at ${row.pt}pt`);
  const by = Object.fromEntries(result.map((row) => [row.text, row.pt]));
  // Chrome stores font sizes in 1/64 px steps, so 22pt reads back as 21.99997pt.
  assert.ok(by["Christmas"] >= 21.99, `Christmas at ${by["Christmas"]}pt`);
  assert.ok(by["Weihnachtsdeko"] >= 14 && by["Weihnachtsdeko"] < 21.99, `long word at ${by["Weihnachtsdeko"]}pt`);
  await ana.ctx.close();
});

test("Scan: a member types the code, gets the box sheet, and opens the box", { timeout: 120_000 }, async () => {
  const w = await world();
  const { page } = w.ben;
  await page.goto(app("#/shelf"));
  await page.locator(".ak-tabbar").getByRole("button", { name: "Scan" }).click();
  await page.locator("[data-scan-page]").waitFor();
  assert.ok(await page.locator("[data-scan-form]").isVisible(), "the typed form is always there");
  assert.equal(await page.locator("[data-scan-form] .field span").innerText(), "Type the code under the QR");

  // Bad shapes and unknown codes show a message, never a sheet.
  await page.locator("#scan-code").fill("K7M");
  await page.locator("[data-scan-find]").click();
  assert.equal(await page.locator("[data-scan-error]").innerText(), "A code has 6 letters and numbers.");
  await page.locator("#scan-code").fill("ZZZZZZ");
  await page.locator("[data-scan-find]").click();
  await page.getByText("We could not find a box for that code").waitFor();
  assert.equal(await page.locator("[data-scan-sheet]").count(), 0);

  const typed = `${w.label.code.slice(0, 3)}-${w.label.code.slice(3)}`.toLowerCase();
  await page.locator("#scan-code").fill(typed);
  await page.locator("[data-scan-find]").click();
  const sheet = page.locator("[data-scan-sheet]");
  await sheet.waitFor();
  assert.equal(await sheet.locator("[data-scan-name]").innerText(), "Camping box");
  assert.equal(await sheet.locator("[data-scan-line]").innerText(), "2 inserts \u00b7 Ana's box");
  assert.ok(await sheet.locator("[data-crate]").count(), "the crate front");
  assert.deepEqual(await sheet.locator("button").allInnerTexts(), ["Open box", "Borrow whole box"]);

  await sheet.getByRole("button", { name: "Open box" }).click();
  await page.getByRole("heading", { level: 1, name: "Camping box" }).waitFor();
  assert.match(page.url(), new RegExp(`#/box/${w.box.id}$`));
  await page.locator("[data-scan-sheet]").waitFor({ state: "detached" });

  // Borrow whole box opens the box page with the borrow sheet already open.
  await page.goto(app("#/scan"));
  await page.locator("#scan-code").fill(w.label.code);
  await page.locator("[data-scan-find]").click();
  await page.locator("[data-scan-sheet]").getByRole("button", { name: "Borrow whole box" }).click();
  await page.locator("#box-request-form").waitFor();
  assert.match(page.url(), new RegExp(`#/box/${w.box.id}/borrow$`));
  assert.ok(await page.locator("[data-sheet-plan]").isVisible());

  // The owner gets Open box only.
  const owner = w.ana.page;
  await owner.goto(app("#/mine"));
  await owner.locator(".ak-tabbar").getByRole("button", { name: "Scan" }).click();
  await owner.locator("#scan-code").fill(w.label.code);
  await owner.locator("[data-scan-find]").click();
  const mine = owner.locator("[data-scan-sheet]");
  await mine.waitFor();
  assert.deepEqual(await mine.locator("button").allInnerTexts(), ["Open box"]);
  assert.equal(await mine.locator("[data-scan-line]").innerText(), "2 inserts \u00b7 Your box");

  // Someone outside the group learns nothing.
  await w.cleo.page.goto(app("#/scan"));
  await w.cleo.page.locator("#scan-code").fill(w.label.code);
  await w.cleo.page.locator("[data-scan-find]").click();
  await w.cleo.page.getByText("We could not find a box for that code").waitFor();
  for (const who of [w.ana, w.ben, w.cleo]) await who.ctx.close();
});

/** Stubs of a camera (a canvas stream) and a QR detector. Set up before the page loads. */
function cameraStubs(): void {
  const w = window as any;
  w.__streams = [] as MediaStream[];
  w.__asked = 0;
  w.__calls = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    w.__asked += 1;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 48;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#246";
    g.fillRect(0, 0, 64, 48);
    setInterval(() => g.fillRect(0, 0, 64, 48), 50);
    const stream = canvas.captureStream(15);
    w.__streams.push(stream);
    return stream;
  };
  w.BarcodeDetector = class {
    static async getSupportedFormats() { return ["ean_13", "qr_code"]; }
    async detect() {
      w.__calls += 1;
      // The first few frames show some other QR code, then the sticker.
      return [{ rawValue: w.__calls <= 3 ? "https://example.org/menu" : w.__label }];
    }
  };
}

test("Scan: the camera path with stubbed getUserMedia and BarcodeDetector ends in the box sheet, and the camera stops on leaving", { timeout: 120_000 }, async () => {
  const w = await world(cameraStubs);
  const { page } = w.ben;
  await page.addInitScript((url) => { (window as any).__label = url; }, w.label.url);
  await page.goto(app("#/scan"));
  await page.locator("[data-scan-page]").waitFor();
  await page.getByText("That QR code is not a Boxophil label.").waitFor();
  assert.equal(await page.locator("[data-scan-fallback]").isVisible(), false, "no fallback when the camera works");
  const sheet = page.locator("[data-scan-sheet]");
  await sheet.waitFor();
  assert.equal(await sheet.locator("[data-scan-name]").innerText(), "Camping box");
  assert.equal(await sheet.locator("[data-scan-line]").innerText(), "2 inserts \u00b7 Ana's box");
  assert.deepEqual(await sheet.locator("button").allInnerTexts(), ["Open box", "Borrow whole box"]);
  assert.equal(await page.evaluate(() => (window as any).__asked), 1, "the camera was opened once");
  assert.ok(await page.locator("#scan-video").isVisible());
  assert.deepEqual(await page.evaluate(() => (window as any).__streams.map((s: MediaStream) => s.getTracks().map((t) => t.readyState))), [["live"]]);

  // While the sheet is up scanning pauses: the detector is not asked again and again.
  const calls = await page.evaluate(() => (window as any).__calls);
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => (window as any).__calls), calls, "paused while the box is shown");

  await sheet.getByRole("button", { name: "Open box" }).click();
  await page.getByRole("heading", { level: 1, name: "Camping box" }).waitFor();
  await page.waitForFunction(() => (window as any).__streams.every((s: MediaStream) => s.getTracks().every((t) => t.readyState === "ended")));
  const after = await page.evaluate(() => (window as any).__calls);
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => (window as any).__calls), after, "no detection after leaving the route");

  // The same camera path, leaving by a tab instead of a result, also stops the camera.
  // Scan is a tab root now, so coming back from the box page pops with a slide. A fresh load keeps this click ahead of the first found sheet.
  await page.goto("about:blank");
  await page.goto(app("#/scan"));
  await page.locator("#scan-video").waitFor({ state: "visible" });
  await page.locator("nav.ak-tabbar").getByRole("button", { name: /You/ }).click();
  await page.waitForFunction(() => (window as any).__streams.every((s: MediaStream) => s.getTracks().every((t) => t.readyState === "ended")));
  for (const who of [w.ana, w.ben, w.cleo]) await who.ctx.close();
});

test("Scan: without BarcodeDetector, or with the camera refused, the fallback text and the typed form show", { timeout: 120_000 }, async () => {
  // No BarcodeDetector: the camera is not even opened.
  const plain = await world(() => {
    const w = window as any;
    delete w.BarcodeDetector;
    w.__asked = 0;
    navigator.mediaDevices.getUserMedia = async () => { w.__asked += 1; throw new Error("not expected"); };
  });
  const a = plain.ben.page;
  await a.goto(app("#/scan"));
  const fallback = a.locator("[data-scan-fallback]");
  await fallback.waitFor();
  assert.equal(await fallback.innerText(), "This browser cannot read QR codes from the camera. Type the code under the QR instead.");
  assert.equal(await a.evaluate(() => (window as any).__asked), 0);
  assert.equal(await a.locator("#scan-video").isVisible(), false);
  await a.locator("#scan-code").fill(plain.label.code);
  await a.locator("[data-scan-find]").click();
  await a.locator("[data-scan-sheet]").waitFor();
  for (const who of [plain.ana, plain.ben, plain.cleo]) await who.ctx.close();

  // A detector but a refused camera.
  const refused = await world(() => {
    const w = window as any;
    w.BarcodeDetector = class {
      static async getSupportedFormats() { return ["qr_code"]; }
      async detect() { return []; }
    };
    navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error("denied"), { name: "NotAllowedError" }); };
  });
  const b = refused.ben.page;
  await b.goto(app("#/scan"));
  await b.locator("[data-scan-fallback]").waitFor();
  assert.equal(await b.locator("[data-scan-fallback]").innerText(), "We need permission to use the camera. Allow it in your browser settings, or type the code under the QR.");
  assert.ok(await b.locator("[data-scan-form]").isVisible());
  for (const who of [refused.ana, refused.ben, refused.cleo]) await who.ctx.close();

  // A detector but no camera at all.
  const none = await world(() => {
    const w = window as any;
    w.BarcodeDetector = class {
      static async getSupportedFormats() { return ["qr_code"]; }
      async detect() { return []; }
    };
    navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error("none"), { name: "NotFoundError" }); };
  });
  const c = none.ben.page;
  await c.goto(app("#/scan"));
  await c.locator("[data-scan-fallback]").waitFor();
  assert.equal(await c.locator("[data-scan-fallback]").innerText(), "No camera found on this device. Type the code under the QR instead.");
  for (const who of [none.ana, none.ben, none.cleo]) await who.ctx.close();
});
