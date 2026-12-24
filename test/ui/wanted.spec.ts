import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright-core";
import { openAlerts, openWelcome, signUp, useLoaner } from "./harness.js";

const loaner = useLoaner();

const tab = (page: Page, name: string) => page.locator(".ak-tabbar").getByRole("button", { name }).click();
const card = (page: Page, text: string) => page.locator("article[data-wanted]").filter({ hasText: text });

/** Shelf tab, the menu next to the bell, the Wanted row, and the Wanted screen with its back button to the Shelf. */
async function openWanted(page: Page) {
  await tab(page, "Shared");
  await page.locator("[data-needs-menu]").click();
  await page.locator("[data-needs-row='wanted']").click();
  await page.getByRole("heading", { level: 1, name: "Wanted" }).waitFor();
}

test("a member asks the group, another says I have it, the author is alerted, opens it and closes it", { timeout: 120_000 }, async () => {
  const errors: string[] = [];
  const alexCtx = await loaner.phone();
  const beaCtx = await loaner.phone();
  const loneCtx = await loaner.phone();
  const alex = await alexCtx.newPage();
  const bea = await beaCtx.newPage();
  const lone = await loneCtx.newPage();
  for (const [page, who] of [[alex, "alex"], [bea, "bea"], [lone, "lone"]] as const) {
    page.on("pageerror", (error) => errors.push(`${who}: ${error}`));
  }

  // Alex makes a group and Bea joins.
  await openWelcome(alex, loaner.baseUrl);
  await alex.locator("#name").fill("Alex");
  await alex.locator("#email").fill("alex@example.com");
  await alex.getByRole("button", { name: "Get started" }).click();
  await alex.locator(".ak-tabbar").getByRole("button", { name: "Shared" }).click();
  await alex.getByRole("heading", { name: "No groups yet" }).waitFor();
  await alex.locator("#group-name").fill("Flat 3B");
  await alex.getByRole("button", { name: "Create group" }).click();
  await alex.locator("#group-switch").waitFor();
  await tab(alex, "You");
  await alex.getByRole("button", { name: "Copy invite link" }).click();
  await alex.getByText("Invite link copied").waitFor();
  const invite = await alex.evaluate(() => navigator.clipboard.readText());
  await bea.goto(invite);
  await bea.locator("#name").fill("Bea");
  await bea.locator("#email").fill("bea@example.com");
  await bea.getByRole("button", { name: "Join Flat 3B" }).click();
  await bea.locator("nav.ak-tabbar").waitFor();

  // Alex opens Wanted from the menu next to the bell, sees the empty state, then posts from the sheet. One group, so there is no picker.
  await tab(alex, "Shared");
  await alex.locator("[data-needs-menu]").waitFor();
  assert.equal(await alex.locator("[data-mascot]").count(), 0, "the example box fills the shelf, so no mascot band");
  assert.equal(await alex.locator("[data-wanted-section]").count(), 0, "the Shelf has no Wanted section");
  await openWanted(alex);
  await alex.getByRole("heading", { name: "Nothing wanted right now" }).waitFor();
  await alex.locator("#wanted-screen-ask").click();
  await alex.getByRole("dialog", { name: "Does anyone have ...?" }).waitFor();
  assert.equal(await alex.locator("#wanted-group").count(), 0, "no group picker with one group");
  await alex.locator("#wanted-send").click();
  await alex.getByText("Write what you are looking for.").waitFor();
  await alex.locator("#wanted-text").fill("A tile cutter for Saturday");
  await alex.locator("#wanted-send").click();
  await card(alex, "A tile cutter for Saturday").waitFor();
  assert.equal(await card(alex, "A tile cutter").locator("[data-have-it]").count(), 0, "the author has no I have it");

  // Bea sees it and taps I have it, once.
  await bea.reload();
  await tab(bea, "Shared");
  await bea.locator("[data-needs-menu]").waitFor();
  await openWanted(bea);
  const beaCard = card(bea, "A tile cutter for Saturday");
  await beaCard.waitFor();
  assert.match(await beaCard.innerText(), /Asked by Alex/);
  await beaCard.locator("[data-have-it]").click();
  await beaCard.locator("[data-replied]").waitFor();
  assert.equal(await beaCard.locator("[data-have-it]").count(), 0);

  // Alex gets an alert that says who has it, and opens the request from it.
  await alex.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await alex.locator("[data-alerts-bell] .ak-badge").waitFor();
  await openAlerts(alex);
  const note = alex.locator("[data-note='wanted_reply']");
  await note.waitFor();
  assert.match(await note.innerText(), /Bea has it/);
  await note.getByRole("button", { name: "Open" }).click();
  await alex.locator("[data-wanted-detail]").waitFor();
  assert.match(alex.url(), /#\/wanted\//);
  await alex.locator("[data-wanted-replies]").getByText("Bea has it").waitFor();

  // The group chat is one tap away.
  await alex.locator("[data-open-chat]").click();
  await alex.locator(".ak-room-compose").waitFor();
  assert.match(alex.url(), /#\/chat$/, "the chat link selects the group and shows the Chat tab");
  await alex.goBack();
  await alex.locator("[data-wanted-detail]").waitFor();

  // Alex closes it from the detail, and it leaves the open list.
  await alex.locator("[data-close-wanted]").click();
  await alex.getByText("This request is closed.").waitFor();
  await openWanted(alex);
  await alex.getByRole("heading", { name: "Nothing wanted right now" }).waitFor();
  assert.equal(await card(alex, "A tile cutter").count(), 0);

  // Someone with no groups is not offered the poster.
  await signUp(lone, loaner.baseUrl, "Lone");
  await lone.locator(".ak-tabbar").getByRole("button", { name: "Shared" }).click();
  await lone.getByRole("heading", { name: "No groups yet" }).waitFor();
  assert.equal(await lone.locator("[data-mascot]").count(), 0);
  assert.equal(await lone.locator("[data-wanted-section]").count(), 0);

  assert.deepEqual(errors, []);
});
