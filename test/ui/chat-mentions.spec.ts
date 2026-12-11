import assert from "node:assert/strict";
import test from "node:test";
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

/** Ana, Bea and Cy in one group, each having said one thing. Fake data only. */
async function trio() {
  const names = ["Ana", "Bea", "Cy"];
  const tokens: string[] = [];
  for (const name of names) tokens.push((await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` })).token);
  loaner.db.prepare("UPDATE users SET email_verified_at = ?").run(Date.now());
  const group = (await call("POST", "/api/groups", tokens[0], { name: "Flat 3B" })).group;
  for (const token of tokens.slice(1)) await call("POST", `/api/invites/${group.inviteCode}/join`, token);
  for (const [i, name] of names.entries()) await call("POST", `/api/groups/${group.id}/chat`, tokens[i], { text: `Hello from ${name}` });
  return { tokens, group };
}

/** A signed-in phone at the Chat tab. */
async function openChat(token: string) {
  const ctx = await loaner.phone();
  await ctx.addInitScript((t) => { localStorage.setItem("loaner_token", t); sessionStorage.setItem("ak-install-prompt-dismissed", "1"); }, token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/chat`);
  await page.locator(".ak-room-compose").waitFor();
  return { ctx, page };
}


test("mentions on a phone: unique colours, the @ picker, a coloured mention, and the alert for the person tagged", { timeout: 120_000 }, async () => {
  const { tokens } = await trio();
  const { ctx, page } = await openChat(tokens[0]);
  assert.deepEqual(await page.evaluate(() => document.documentElement.clientWidth), 390);
  assert.equal(await page.evaluate(() => document.documentElement.clientHeight), 844);
  await page.locator(".ak-room-msg", { hasText: "Hello from Cy" }).waitFor();

  // Three people, three different name colours and three different bar colours.
  const bars = await page.locator(".ak-room-msg").evaluateAll((els) => els.map((el) => (el as HTMLElement).style.getPropertyValue("--person")));
  assert.equal(new Set(bars).size, 3, "three distinct bars");
  const names = await page.locator(".ak-room-msg .ak-room-name").evaluateAll((els) => els.map((el) => getComputedStyle(el).color));
  assert.equal(names.length, 3);
  assert.equal(new Set(names).size, 3, "three distinct name colours");

  // Typing @ opens the picker with the other two, not me.
  const input = page.locator(".ak-room-compose textarea");
  await input.click();
  await input.pressSequentially("@");
  const options = page.locator(".ak-room-mention-option");
  await options.first().waitFor();
  assert.deepEqual(await page.locator(".ak-room-mention-name").allTextContents(), ["Bea", "Cy"]);
  await input.pressSequentially("b");
  await page.waitForFunction(() => document.querySelectorAll(".ak-room-mention-option").length === 1);
  assert.deepEqual(await page.locator(".ak-room-mention-name").allTextContents(), ["Bea"]);

  // Tapping the option keeps the keyboard up and completes the name.
  await options.first().tap();
  assert.equal(await input.inputValue(), "@Bea ");
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "TEXTAREA");

  await input.pressSequentially("lunch?");
  await page.locator(".ak-room-send").click();
  const sent = page.locator(".ak-room-msg:not(.is-pending)", { hasText: "lunch?" });
  await sent.waitFor();
  const mention = sent.locator(".ak-room-mention");
  assert.equal(await mention.textContent(), "@Bea");
  assert.equal(await sent.locator(".ak-room-mention.is-me").count(), 0, "not me, so not marked");

  // Bea sees one unread alert, opens it, and lands on the chat with the mention marked as hers.
  const bea = await openChat(tokens[1]);
  const bell = bea.page.locator("[data-alerts-bell] .bell-badge");
  await bell.waitFor();
  assert.equal((await bell.textContent())?.trim(), "1");
  await bea.page.locator("[data-alerts-bell]").click();
  const card = bea.page.locator('[data-note="chat_mention"]');
  await card.waitFor();
  assert.equal(await card.count(), 1);
  assert.match((await card.textContent()) ?? "", /Ana mentioned you/);
  assert.ok(!(await card.textContent())!.includes("lunch"), "no message text in the alert");
  await card.getByRole("button", { name: "Open" }).click();
  await bea.page.locator(".ak-room-compose").waitFor();
  assert.match(bea.page.url(), /#\/chat$/, "a chat link selects the group and opens the Chat tab");
  const mine = bea.page.locator(".ak-room-mention.is-me");
  await mine.waitFor();
  assert.equal(await mine.textContent(), "@Bea");

  await bea.ctx.close();
  await ctx.close();
});
