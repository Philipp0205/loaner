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

const person = async (name: string) =>
  (await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` })).token as string;

/** A signed-in phone (390 px) on the Shelf. */
async function open(token: string, options: Parameters<typeof loaner.phone>[0] = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await loaner.phone(options);
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/shelf`);
  await page.locator("[data-mascot]").waitFor();
  return { ctx, page };
}

/** Ana and Ben in one group, Ana with a tent on the shelf. Fake data only. */
async function seed(prefix: string) {
  const ana = await person(`${prefix}Ana`);
  const ben = await person(`${prefix}Ben`);
  const { group } = await call("POST", "/api/groups", ana, { name: "Flat 3B" });
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben);
  const { item } = await call("POST", "/api/items", ana, { name: "Tent", groupIds: [group.id], lendable: true });
  const { today } = await call("GET", "/api/me", ben);
  return { ana, ben, group, item, today };
}

const bubble = (page: Page) => page.locator(".ak-speech-bubble");

test("the mascot sits under the header at 96 px, shows the hint and opens the Ask the group form", { timeout: 90_000 }, async () => {
  const { ana } = await seed("Hint");
  const { page } = await open(ana);
  const box = await page.locator("[data-mascot]").boundingBox();
  assert.ok(box && Math.round(box.width) === 96 && Math.round(box.height) === 96, `96 px (${box?.width})`);
  assert.equal(await page.locator("[data-mascot]").getAttribute("aria-label"), "Ask the group for something you need");
  assert.equal(await page.locator(".mascot-row svg").getAttribute("aria-hidden"), "true");
  await page.getByText("Need something?").waitFor();
  await page.getByText("Tap to ask the group").waitFor();
  assert.equal(await bubble(page).count(), 0, "nothing open: the hint, not a bubble");
  assert.equal(await page.getByRole("button", { name: "Ask the group", exact: true }).count(), 0, "the old button is gone");
  await page.locator("[data-mascot]").click();
  await page.getByRole("dialog", { name: "Does anyone have ...?" }).waitFor();
});

test("the mascot button has no border", { timeout: 90_000 }, async () => {
  const { ana } = await seed("Bare");
  const { page } = await open(ana);
  const width = await page.locator("[data-mascot]").evaluate((b) => getComputedStyle(b).borderTopWidth);
  assert.equal(width, "0px");
});

test("a request on my tent shows a bubble beside the mascot with the name and item, and tapping it opens the sheet", { timeout: 90_000 }, async () => {
  const { ana, ben, item, today } = await seed("Req");
  await call("POST", `/api/items/${item.id}/requests`, ben, { from: today, until: today, message: "" });
  const { page } = await open(ana);
  await bubble(page).waitFor();
  assert.match(await bubble(page).innerText(), /^ReqBen would like your Tent, \d+ \w{3}/);
  assert.equal(await bubble(page).getAttribute("aria-live"), "polite");
  assert.equal(await page.locator("[data-mascot]").getAttribute("data-mood"), "excited");
  assert.equal(await bubble(page).locator("xpath=..").evaluate((p) => p.classList.contains("mascot-row")), true, "inside the mascot row");
  assert.equal(await page.locator(".ak-mascot-bubble:not([hidden])").count(), 0, "the old inline bubble is not used");
  await bubble(page).click();
  await page.getByRole("dialog", { name: "Requests and wanted" }).waitFor();
});

test("a wanted post from Ben gives a bubble with his words", { timeout: 90_000 }, async () => {
  const { ana, ben, group } = await seed("Want");
  await call("POST", `/api/groups/${group.id}/wanted`, ben, { text: "a tile cutter" });
  const { page } = await open(ana);
  await bubble(page).waitFor();
  assert.match(await bubble(page).innerText(), /WantBen asks: "a tile cutter"/);
  assert.equal(await page.locator("[data-wanted-section]").count(), 0, "no Wanted section on the Shelf");
});

test("with several wanted posts open the bubble gives a summary", { timeout: 90_000 }, async () => {
  const { ana, ben, group } = await seed("Many");
  await call("POST", `/api/groups/${group.id}/wanted`, ben, { text: "a ladder" });
  await call("POST", `/api/groups/${group.id}/wanted`, ben, { text: "a saw" });
  const { page } = await open(ana);
  await bubble(page).waitFor();
  assert.equal((await bubble(page).innerText()).trim(), "2 new wanted items");
});

test("the bubble waits 1.5 s, shows at most 3 times a day, and a fourth visit has only the hint", { timeout: 120_000 }, async () => {
  const { ana, ben, group } = await seed("Cap");
  await call("POST", `/api/groups/${group.id}/wanted`, ben, { text: "a ladder" });
  const { ctx, page } = await open(ana);
  assert.equal(await bubble(page).count(), 0, "not at once");
  await bubble(page).waitFor();
  for (let visit = 2; visit <= 3; visit += 1) {
    await page.reload();
    await bubble(page).waitFor();
  }
  assert.match(await page.evaluate(() => localStorage.getItem("loaner_mascot_bubble") ?? ""), /"count":3/);
  await page.reload();
  await page.locator("[data-mascot]").waitFor();
  await page.waitForTimeout(3000);
  assert.equal(await bubble(page).count(), 0, "no fourth bubble today");
  await page.getByText("Need something?").waitFor();
  assert.equal(await page.locator("[data-mascot]").getAttribute("data-mood"), "excited", "still excited while something is open");
  await ctx.close();
});

test("reduced motion has no animation or eye movement, and the mascot reads in light and dark", { timeout: 90_000 }, async () => {
  const { ana, ben, group } = await seed("Calm");
  await call("POST", `/api/groups/${group.id}/wanted`, ben, { text: "a tile cutter" });
  for (const scheme of ["light", "dark"] as const) {
    const { ctx, page } = await open(ana, { colorScheme: scheme, reducedMotion: scheme === "light" ? "reduce" : "no-preference" });
    await bubble(page).waitFor();
    const row = (await page.locator(".mascot-row").boundingBox())!;
    await page.screenshot({ path: `/tmp/opencode/mascot-${scheme}.png`, clip: { x: 0, y: Math.max(0, row.y - 8), width: 390, height: row.height + 16 } });
    if (scheme === "light") {
      assert.equal(await page.locator("[data-mascot]").evaluate((b) => b.classList.contains("ak-mascot-still")), true);
      const styles = await page.locator("[data-mascot]").evaluate((b) => {
        const pupils = b.querySelector(".ak-m-pupils") as SVGElement;
        return { button: getComputedStyle(b).animationName, pupils: getComputedStyle(pupils).transitionDuration };
      });
      assert.equal(styles.button, "none");
      assert.equal(styles.pupils, "0s");
      await page.waitForTimeout(6500);
      assert.equal(await page.locator("[data-mascot]").getAttribute("data-eyes"), "big", "no blink in reduced motion");
    }
    await ctx.close();
  }
});
