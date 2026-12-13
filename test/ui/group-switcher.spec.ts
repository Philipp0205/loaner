import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openShelfLoose } from "./loose-nav.js";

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

/** A lendable insert shared to one group. */
const addItem = (token: string, name: string, groupId: string) =>
  call("POST", "/api/items", token, { name, groupIds: [groupId], lendable: true });

async function open(token: string, route: string, width = 390): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await loaner.phone({ viewport: { width, height: 844 } });
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app${route}`);
  await page.locator("nav.ak-tabbar").waitFor();
  return { ctx, page };
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const button = (page: Page) => page.locator("button#group-switch");
const menu = (page: Page) => page.locator(".group-menu");
const nameOf = async (page: Page) => (await page.locator("#group-switch .group-switch-name, #group-switch.group-switch-name").first().textContent())?.trim() ?? "";

/** Two groups, Ana in both, with one lendable insert in each. Ben (in both) has unread chat in "Climbing club". */
async function twoGroups(tag: string) {
  const ana = await person(`Ana${tag}`);
  const ben = await person(`Ben${tag}`);
  const flat = (await call("POST", "/api/groups", ana, { name: "Flat 3B" })).group;
  const club = (await call("POST", "/api/groups", ana, { name: "Climbing club" })).group;
  await call("POST", `/api/invites/${flat.inviteCode}/join`, ben);
  await call("POST", `/api/invites/${club.inviteCode}/join`, ben);
  await addItem(ana, "Cordless drill", flat.id);
  await addItem(ana, "Rope", club.id);
  return { ana, ben, flat, club };
}

test("the switcher is a button above the title, opens a menu with both groups, and switching changes the Shelf", { timeout: 90_000 }, async () => {
  const { ana } = await twoGroups("sw");
  const { ctx, page } = await open(ana, "#/shelf");
  await page.locator("[data-needs-menu]").waitFor();

  assert.equal(await page.locator("select").count(), 0, "no native select any more");
  await button(page).waitFor();
  assert.equal(await button(page).getAttribute("aria-haspopup"), "true");
  assert.equal(await button(page).getAttribute("aria-expanded"), "false");
  const switchBox = (await button(page).boundingBox())!;
  const titleBox = (await page.getByRole("heading", { level: 1, name: "Shared" }).boundingBox())!;
  assert.ok(switchBox.x < 40, `on the left (${switchBox.x})`);
  assert.ok(switchBox.y + switchBox.height <= titleBox.y + 4, "just above the large title");
  assert.ok((await page.locator("[data-needs-menu]").boundingBox())!.x > 150, "the Requests and wanted button stays on the right");

  const first = await nameOf(page);
  const second = first === "Flat 3B" ? "Climbing club" : "Flat 3B";
  const firstItem = first === "Flat 3B" ? "Cordless drill" : "Rope";
  const secondItem = first === "Flat 3B" ? "Rope" : "Cordless drill";
  await openShelfLoose(page);
  await page.locator("button.tile", { hasText: firstItem }).waitFor();
  await page.goBack();
  await button(page).waitFor();

  await button(page).click();
  await menu(page).waitFor();
  assert.equal(await button(page).getAttribute("aria-expanded"), "true");
  const rows = menu(page).getByRole("button");
  assert.deepEqual((await rows.allTextContents()).map((text) => text.trim()).sort(), ["Climbing club", "Flat 3B"]);
  assert.equal(await menu(page).locator("[aria-current]").count(), 1);
  assert.match((await menu(page).locator("[aria-current]").textContent()) ?? "", new RegExp(first), "the current group is highlighted");
  assert.equal(await page.evaluate(() => document.activeElement?.closest(".group-menu") !== null), true, "focus moved into the menu");
  assert.equal(await noSideScroll(page), true);

  await menu(page).getByRole("button", { name: second }).click();
  await menu(page).waitFor({ state: "detached" });
  await openShelfLoose(page);
  await page.locator("button.tile", { hasText: secondItem }).waitFor();
  assert.equal(await page.locator("button.tile", { hasText: firstItem }).count(), 0, "the Shelf shows the other group");
  await page.goBack();
  await button(page).waitFor();
  assert.equal(await nameOf(page), second);
  assert.equal(await button(page).getAttribute("aria-expanded"), "false");
  await ctx.close();
});

test("Escape and a tap outside close the menu, and Escape puts focus back on the button", { timeout: 90_000 }, async () => {
  const { ana } = await twoGroups("esc");
  const { ctx, page } = await open(ana, "#/shelf");
  await button(page).waitFor();

  await button(page).click();
  await menu(page).waitFor();
  await page.keyboard.press("Escape");
  await menu(page).waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "group-switch", "focus is back on the button");
  assert.equal(await button(page).getAttribute("aria-expanded"), "false");

  await button(page).click();
  await menu(page).waitFor();
  await page.mouse.click(380, 30);
  await menu(page).waitFor({ state: "detached" });

  // Picking the group that is already selected only closes the menu.
  const current = await nameOf(page);
  await button(page).click();
  await menu(page).getByRole("button", { name: current }).click();
  await menu(page).waitFor({ state: "detached" });
  assert.equal(await nameOf(page), current);
  await ctx.close();
});

test("a group with unread chat has a red dot in the menu, and the button hints at it", { timeout: 90_000 }, async () => {
  const { ana, ben, flat, club } = await twoGroups("dot");
  await call("POST", `/api/groups/${club.id}/chat`, ana, { text: "Ropes are in the shed" });
  await call("POST", `/api/groups/${flat.id}/chat`, ana, { text: "Drill is back" });
  const { ctx, page } = await open(ben, "#/shelf");
  await button(page).waitFor();
  assert.equal(await button(page).locator(".unread-dot").count(), 1, "the other group has unread chat");
  await button(page).click();
  await menu(page).waitFor();
  assert.equal(await menu(page).locator(".unread-dot").count(), 2, "both groups have unread chat");
  await ctx.close();
});

test("with one group the name is plain text, with no chevron and no menu", { timeout: 90_000 }, async () => {
  const solo = await person("Anaone");
  const group = (await call("POST", "/api/groups", solo, { name: "Just me" })).group;
  await addItem(solo, "Ladder", group.id);
  const { ctx, page } = await open(solo, "#/shelf");
  await page.locator("#group-switch").waitFor();
  assert.equal((await page.locator("#group-switch").textContent())?.trim(), "Just me");
  assert.equal(await page.locator("button#group-switch").count(), 0);
  assert.equal(await page.locator(".group-switch svg").count(), 0, "no chevron");
  assert.equal(await page.locator("[aria-haspopup]").count(), 0);
  await page.locator("#group-switch").click();
  assert.equal(await menu(page).count(), 0);
  await ctx.close();
});

for (const [width, scheme] of [[360, "light"], [390, "dark"]] as const) {
  test(`the switcher fits at ${width}px in ${scheme} mode, with a long group name`, { timeout: 90_000 }, async () => {
    const ana = await person(`Anafit${width}`);
    await call("POST", "/api/groups", ana, { name: "Eurobox fetishists and their friends" });
    await call("POST", "/api/groups", ana, { name: "Climbing club" });
    const ctx = await loaner.phone({ viewport: { width, height: 844 }, colorScheme: scheme });
    await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), ana);
    await skipWhatsNew(ctx);
    const page = await ctx.newPage();
    await page.goto(`${loaner.baseUrl}/app#/shelf`);
    await button(page).waitFor();
    assert.equal(await noSideScroll(page), true, "closed");
    await button(page).click();
    await menu(page).waitFor();
    assert.equal(await noSideScroll(page), true, "open");
    const box = (await menu(page).boundingBox())!;
    assert.ok(box.x >= 0 && box.x + box.width <= width, `the menu is on screen (${box.x}, ${box.width})`);
    const bg = await menu(page).evaluate((el) => getComputedStyle(el).backgroundColor);
    const light = scheme === "light";
    const channels = bg.match(/\d+/g)!.map(Number);
    assert.ok(light ? channels[0] > 200 : channels[0] < 80, `the menu follows ${scheme} mode (${bg})`);
    await ctx.close();
  });
}
