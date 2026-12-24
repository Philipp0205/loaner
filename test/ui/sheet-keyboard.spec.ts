import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

const loaner = useLoaner();
const KB_VIEW = 470; // visible height with the keyboard up, on an 844 px tall phone

async function call(method: string, url: string, token: string | null, body?: unknown): Promise<any> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${loaner.baseUrl}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} -> ${res.status}`);
  return res.json();
}

/** One person in two groups, so the Group select shows. Fake data only. */
async function seed(name: string) {
  const token = (await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` })).token as string;
  await call("POST", "/api/groups", token, { name: "Flat 3B" });
  await call("POST", "/api/groups", token, { name: "Climbing club" });
  return token;
}

async function open(token: string, route: string) {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app${route}`);
  return { ctx, page };
}

/** Fakes the Android keyboard: only the visual viewport shrinks, the layout viewport stays tall. */
const keyboard = (page: Page, up: boolean) =>
  page.evaluate(`(() => {
    const vv = window.visualViewport;
    if (${up}) Object.defineProperty(vv, "height", { configurable: true, get: () => ${KB_VIEW} });
    else delete vv.height;
    vv.dispatchEvent(new Event("resize"));
  })()`);

const rectOf = (page: Page, selector: string) =>
  page.evaluate((s) => {
    const r = document.querySelector(s)!.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom };
  }, selector);

/** Waits until the sheet sits above the keyboard, then checks the field and the button are in view. */
async function assertAboveKeyboard(page: Page, field: string, submit: string) {
  await page.waitForFunction(([h]) => document.querySelector(".ak-sheet")!.getBoundingClientRect().bottom <= h + 1, [KB_VIEW], { timeout: 10_000 });
  await page.waitForFunction(([s, h]) => {
    const r = document.querySelector(s as string)!.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= (h as number) + 1;
  }, [field, KB_VIEW] as const, { timeout: 10_000 });
  for (const selector of [field, submit]) {
    const r = await rectOf(page, selector);
    assert.ok(r.top >= 0 && r.bottom <= KB_VIEW + 1, `${selector} is visible above the keyboard (${r.top}..${r.bottom})`);
  }
  const sheet = await rectOf(page, ".ak-sheet");
  assert.ok(sheet.bottom <= KB_VIEW + 1, `sheet bottom ${sheet.bottom}`);
}

async function assertBackToBottom(page: Page) {
  await keyboard(page, false);
  await page.waitForFunction(() => Math.abs(document.querySelector(".ak-sheet")!.getBoundingClientRect().bottom - window.innerHeight) < 1, undefined, { timeout: 10_000 });
}

test("the Does anyone have sheet rides above the keyboard and drops back when it closes", { timeout: 90_000 }, async () => {
  const { ctx, page } = await open(await seed("Kbwant"), "#/shelf");
  await page.locator("[data-needs-menu]").click();
  await page.locator("[data-needs-ask]").click();
  await page.getByRole("dialog", { name: "Does anyone have ...?" }).waitFor();
  await page.locator("#wanted-group").waitFor();
  await page.locator("#wanted-text").focus();
  await keyboard(page, true);
  await assertAboveKeyboard(page, "#wanted-text", "#wanted-send");
  await assertBackToBottom(page);
  await ctx.close();
});

test("the Send feedback sheet rides above the keyboard and drops back when it closes", { timeout: 90_000 }, async () => {
  const { ctx, page } = await open(await seed("Kbfeed"), "#/you");
  await page.locator("#open-feedback").click();
  await page.getByRole("dialog", { name: "Send feedback" }).waitFor();
  await page.locator("#feedback-text").focus();
  await keyboard(page, true);
  await assertAboveKeyboard(page, "#feedback-text", "#feedback-send");
  await assertBackToBottom(page);
  await ctx.close();
});
