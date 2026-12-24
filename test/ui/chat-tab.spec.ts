import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { openAlerts, useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";
import { openShared } from "./shelf-nav.js";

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

/** A signed-in phone at /app#/route. */
async function open(token: string, route: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app${route}`);
  await page.locator("nav.ak-tabbar").waitFor();
  return { ctx, page };
}

// Not exact: with unread messages the button's name also carries the badge label.
const tab = (page: Page, name: string) => page.locator(".ak-tabbar").getByRole("button", { name, exact: false });
const h1 = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test("the tab bar has Chat and no Alerts, and the bell sits on every main tab", { timeout: 90_000 }, async () => {
  const ana = await person("Anachat");
  await call("POST", "/api/groups", ana, { name: "Flat 3B" });
  const { ctx, page } = await open(ana, "#/shelf");

  const labels = await page.locator(".ak-tabbar button").allInnerTexts();
  assert.deepEqual(labels.map((text) => text.replace(/\d+/g, "").trim()), ["Shelf", "Scan", "Chat", "You"]);
  assert.equal(await tab(page, "Alerts").count(), 0, "no Alerts tab");

  for (const name of ["Shelf", "Scan", "Chat", "You"]) {
    await tab(page, name).click();
    await h1(page, name).waitFor();
    assert.equal(await page.locator("[data-alerts-bell]").count(), 1, `the bell is on ${name}`);
  }
  const fit = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  assert.equal(fit.scroll, fit.client, "no horizontal scroll with the bell in the header");
  await ctx.close();
});

test("the Chat tab opens the selected group's chat, and the header switcher shows the other chat", { timeout: 90_000 }, async () => {
  const ana = await person("Analist");
  const ben = await person("Benlist");
  const flat = (await call("POST", "/api/groups", ana, { name: "Flat 3B" })).group;
  const club = (await call("POST", "/api/groups", ana, { name: "Climbing club" })).group;
  await call("POST", `/api/invites/${flat.inviteCode}/join`, ben);
  await call("POST", `/api/invites/${club.inviteCode}/join`, ben);
  await call("POST", `/api/groups/${flat.id}/chat`, ana, { text: "Anyone need the drill?" });
  await call("POST", `/api/groups/${club.id}/chat`, ana, { text: "Ropes are in the shed" });
  await call("POST", `/api/groups/${club.id}/chat`, ana, { text: "Second one" });

  const { ctx, page } = await open(ben, "#/shelf");
  const bubbles = page.locator(".ak-room-msg .ak-room-text");
  assert.equal((await page.locator(".ak-tabbar .ak-badge").textContent())?.trim(), "3", "the tab badge is the total over all groups");

  // The selected group is the first one, Flat 3B (the list order of the groups). The tab opens its chat at once.
  const selected = (await page.locator("#group-switch").textContent())?.trim() ?? "";
  const other = selected.startsWith("Flat 3B") ? "Climbing club" : "Flat 3B";
  await tab(page, "Chat").click();
  await page.locator(".ak-room-compose").waitFor();
  assert.equal(await page.locator(".chat-row, .chat-list").count(), 0, "no list screen first");
  assert.match((await page.locator("#group-switch").textContent()) ?? "", new RegExp(selected));
  await bubbles.first().waitFor();
  assert.equal(await tab(page, "Chat").getAttribute("aria-current"), "page", "Chat stays highlighted");

  // The other group has unread chat, so its menu row has a dot. Picking it shows that chat.
  await page.locator("#group-switch").click();
  assert.equal(await page.locator(".group-menu-item", { hasText: other }).locator(".unread-dot").count(), 1);
  await page.locator(".group-menu-item", { hasText: other }).click();
  await page.locator(".group-menu").waitFor({ state: "detached" });
  await page.waitForFunction((name) => document.querySelector("#group-switch")?.textContent?.includes(name), other);
  const text = other === "Flat 3B" ? "Anyone need the drill?" : "Ropes are in the shed";
  await bubbles.filter({ hasText: text }).waitFor();
  assert.match(page.url(), /#\/chat$/);

  // The choice is for the whole app: the Shelf header shows the same group.
  await openShared(page);
  await page.locator("[data-needs-menu]").waitFor();
  assert.match((await page.locator("#group-switch").textContent()) ?? "", new RegExp(other));
  await ctx.close();
});

test("a chat link selects its group and opens the Chat tab", { timeout: 90_000 }, async () => {
  const ana = await person("Analink");
  const flat = (await call("POST", "/api/groups", ana, { name: "Flat 3B" })).group;
  const club = (await call("POST", "/api/groups", ana, { name: "Climbing club" })).group;
  await call("POST", `/api/groups/${club.id}/chat`, ana, { text: "Ropes are in the shed" });
  const { ctx, page } = await open(ana, `#/group/${club.id}/chat`);
  await page.locator(".ak-room-compose").waitFor();
  assert.match(page.url(), /#\/chat$/);
  assert.equal(await page.locator("#group-switch").getAttribute("data-group-id"), club.id);
  await page.locator(".ak-room-msg .ak-room-text", { hasText: "Ropes are in the shed" }).waitFor();
  await page.goto(`${loaner.baseUrl}/app#/group/${flat.id}/chat`);
  await page.waitForFunction((id) => document.querySelector("#group-switch")?.getAttribute("data-group-id") === id, flat.id);
  await ctx.close();
});

test("a one-group member sees the chat with the name as plain text, and a member of none sees the empty state", { timeout: 90_000 }, async () => {
  const solo = await person("Solochat");
  const none = await person("Nonechat");
  await call("POST", "/api/groups", solo, { name: "Just me" });

  const one = await open(solo, "#/chat");
  await h1(one.page, "Chat").waitFor();
  await one.page.locator(".ak-room-compose").waitFor();
  assert.equal((await one.page.locator("#group-switch").textContent())?.trim(), "Just me");
  assert.equal(await one.page.locator("button#group-switch").count(), 0, "plain text, not a button");
  await one.ctx.close();

  const empty = await open(none, "#/chat");
  await empty.page.getByText("No group chats yet").waitFor();
  assert.equal(await empty.page.locator(".ak-room-compose").count(), 0);
  await empty.ctx.close();
});

test("the bell opens Alerts and Back returns to the tab it came from", { timeout: 90_000 }, async () => {
  const ana = await person("Anabell");
  await call("POST", "/api/groups", ana, { name: "Flat 3B" });
  const { ctx, page } = await open(ana, "#/shelf");

  for (const name of ["Scan", "Chat", "You"]) {
    await tab(page, name).click();
    await h1(page, name).waitFor();
    await openAlerts(page);
    assert.equal(await page.locator(".ak-tabbar [aria-current]").count(), 0, "no tab is highlighted on Alerts");
    await page.locator("#alerts-back").click();
    await h1(page, name).waitFor();
  }

  // A direct load of Alerts has nothing to go back to, so Back lands on Shared.
  await page.goto(`${loaner.baseUrl}/app#/alerts`);
  await h1(page, "Alerts").waitFor();
  await page.locator("#alerts-back").click();
  await h1(page, "Shelf").waitFor();
  await ctx.close();
});

test("the You card has no Group chat button", { timeout: 60_000 }, async () => {
  const ana = await person("Anayou");
  await call("POST", "/api/groups", ana, { name: "Flat 3B" });
  const { ctx, page } = await open(ana, "#/you");
  await h1(page, "You").waitFor();
  await page.locator("section.card[data-group]").waitFor();
  assert.equal(await page.getByRole("button", { name: "Group chat" }).count(), 0);
  assert.equal(await page.locator("[data-chat-open]").count(), 0);
  await ctx.close();
});
