import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { openWelcome, useLoaner } from "./harness.js";

const loaner = useLoaner();

const tab = (page: Page, name: string) => page.locator(".ak-tabbar").getByRole("button", { name }).click();
const bubbles = (page: Page) => page.locator(".ak-room-msg .ak-room-text");

async function send(page: Page, text: string) {
  await page.locator(".ak-room-input").fill(text);
  await page.locator(".ak-room-send").click();
}

async function openChat(page: Page) {
  await tab(page, "Chat");
  await page.locator(".ak-room-compose").waitFor();
}

test("two members chat from the Chat tab, see unread on its badge, and mute sticks", { timeout: 120_000 }, async () => {
  const errors: string[] = [];
  const tessCtx = await loaner.phone();
  const boCtx = await loaner.phone({ colorScheme: "dark" });
  const outCtx = await loaner.phone();
  const tess = await tessCtx.newPage();
  const bo = await boCtx.newPage();
  const out = await outCtx.newPage();
  for (const [page, who] of [[tess, "tess"], [bo, "bo"], [out, "out"]] as const) {
    page.on("pageerror", (error) => errors.push(`${who}: ${error}`));
    page.on("console", (msg) => { if (msg.type() === "error" && !/404/.test(msg.text())) errors.push(`${who} console: ${msg.text()}`); });
  }

  // Tess makes a group and Bo joins.
  await openWelcome(tess, loaner.baseUrl);
  await tess.locator("#name").fill("Tess");
  await tess.locator("#email").fill("tess@example.com");
  await tess.getByRole("button", { name: "Get started" }).click();
  await tess.locator(".ak-tabbar").getByRole("button", { name: "Shared" }).click();
  await tess.getByRole("heading", { name: "No groups yet" }).waitFor();
  await tess.locator("#group-name").fill("Flat 3B");
  await tess.getByRole("button", { name: "Create group" }).click();
  await tess.locator("#group-switch").waitFor();
  await tab(tess, "You");
  await tess.getByRole("button", { name: "Copy invite link" }).click();
  await tess.getByText("Invite link copied").waitFor();
  const invite = await tess.evaluate(() => navigator.clipboard.readText());
  await bo.goto(invite);
  await bo.locator("#name").fill("Bo");
  await bo.locator("#email").fill("bo@example.com");
  await bo.getByRole("button", { name: "Join Flat 3B" }).click();
  await bo.locator("nav.ak-tabbar").waitFor();

  // The You card no longer has a chat button. Tess opens the chat from the Chat tab and says hello.
  assert.equal(await tess.locator("section.card[data-group] [data-chat-open]").count(), 0, "no Group chat button on You");
  await openChat(tess);
  assert.match(tess.url(), /#\/chat$/);
  assert.equal(await tess.locator("#chat-mute").getAttribute("aria-pressed"), "false");
  const pane = await tess.locator(".ak-room").boundingBox();
  assert.ok(pane && pane.height > 300, `the pane has a real height (${pane?.height})`);
  await send(tess, "Anyone need the drill?");
  await bubbles(tess).filter({ hasText: "Anyone need the drill?" }).waitFor();

  // Bo sees the unread badge on the Chat tab, then the Chat tab opens the group chat with the message in it.
  await bo.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await bo.locator(".ak-tabbar .ak-badge").waitFor();
  assert.equal((await bo.locator(".ak-tabbar .ak-badge").textContent())?.trim(), "1");
  await tab(bo, "Chat");
  await bubbles(bo).filter({ hasText: "Anyone need the drill?" }).waitFor();
  assert.match(bo.url(), /#\/chat$/);
  await send(bo, "Yes please");

  // Tess's open chat picks the reply up by polling.
  await bubbles(tess).filter({ hasText: "Yes please" }).waitFor({ timeout: 15_000 });
  assert.equal(await bubbles(tess).count(), 2);

  // Opening cleared Bo's tab badge.
  assert.equal(await bo.locator(".ak-tabbar .ak-badge").count(), 0, "no tab badge once read");

  // Mute sticks across a reload.
  await bo.locator("#chat-mute").click();
  await bo.waitForFunction(() => document.querySelector("#chat-mute")?.getAttribute("aria-pressed") === "true");
  await bo.reload();
  await bo.locator("#chat-mute").waitFor();
  assert.equal(await bo.locator("#chat-mute").getAttribute("aria-pressed"), "true");

  // Someone outside the group gets the error screen, not the chat.
  const groupId = (await tess.locator("#group-switch").getAttribute("data-group-id"))!;
  await openWelcome(out, loaner.baseUrl);
  await out.locator("#name").fill("Cara");
  await out.locator("#email").fill("cara@example.com");
  await out.getByRole("button", { name: "Get started" }).click();
  await out.locator("nav.ak-tabbar").waitFor();
  await out.goto(`${loaner.baseUrl}/app#/group/${groupId}/chat`);
  await out.locator("nav.ak-tabbar").waitFor();
  await out.waitForTimeout(500);
  assert.equal(await out.locator(".ak-room").count(), 0, "a non-member never gets the pane");

  assert.deepEqual(errors, []);
});
