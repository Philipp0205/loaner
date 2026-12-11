import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, CDPSession, Locator, Page } from "playwright-core";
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

/** Two friends in one group. Fake data only. */
async function friends(suffix: string) {
  const person = async (name: string) => (await call("POST", "/api/auth/start", null, { name, email: `${name.toLowerCase()}@example.com` })).token as string;
  const ana = await person(`Ana${suffix}`);
  const ben = await person(`Ben${suffix}`);
  // Verified addresses and a closed install banner, so no banner pushes the chat down the page.
  loaner.db.prepare("UPDATE users SET email_verified_at = ? WHERE email IN (?, ?)").run(Date.now(), `ana${suffix.toLowerCase()}@example.com`, `ben${suffix.toLowerCase()}@example.com`);
  const group = (await call("POST", "/api/groups", ana, { name: "Flat 3B" })).group;
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben);
  const say = async (token: string, text: string) => (await call("POST", `/api/groups/${group.id}/chat`, token, { text })).message;
  return { ana, ben, group, say };
}

/** A signed-in phone (or desktop) at the Chat tab, with the What's new sheet out of the way. */
async function openChat(token: string, options: Parameters<typeof loaner.phone>[0] = {}): Promise<{ ctx: BrowserContext; page: Page; cdp: CDPSession }> {
  const ctx = await loaner.phone(options);
  await ctx.addInitScript((t) => { localStorage.setItem("loaner_token", t); sessionStorage.setItem("ak-install-prompt-dismissed", "1"); }, token);
  await skipWhatsNew(ctx);
  const page = await ctx.newPage();
  await page.goto(`${loaner.baseUrl}/app#/chat`);
  await page.locator(".ak-room-compose").waitFor();
  return { ctx, page, cdp: await ctx.newCDPSession(page) };
}

const row = (page: Page, text: string) => page.locator(".ak-room-msg", { hasText: text });
/** The same row by its id, which survives edit mode and deletion (their text changes). */
async function pinned(page: Page, text: string): Promise<Locator> {
  const settled = page.locator(".ak-room-msg:not(.is-pending):not(.is-failed)", { hasText: text });
  const id = await settled.getAttribute("data-id");
  return page.locator(`.ak-room-msg[data-id="${id}"]`);
}
const touch = (cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", x?: number, y?: number) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined || y === undefined ? [] : [{ x, y }] });

/** The point to put a finger on a row: on its text, left of the middle. */
async function fingerSpot(target: Locator): Promise<{ x: number; y: number }> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  return { x: box.x + 40, y: box.y + Math.min(box.height / 2, 30) };
}

/** A finger held on a message for about 650 ms, then lifted. */
async function longPress(page: Page, cdp: CDPSession, target: Locator) {
  const { x, y } = await fingerSpot(target);
  await touch(cdp, "touchStart", x, y);
  await page.waitForTimeout(650);
  await touch(cdp, "touchEnd");
}

/** A finger dragged sideways by dx in small steps. */
async function swipe(page: Page, cdp: CDPSession, target: Locator, dx: number) {
  const { x, y } = await fingerSpot(target);
  await touch(cdp, "touchStart", x, y);
  for (let step = 1; step <= 10; step++) await touch(cdp, "touchMove", x + (dx * step) / 10, y);
  await page.waitForTimeout(80);
  await touch(cdp, "touchEnd");
}

test("chat room on a phone: rows, hold for reactions, swipe to reply, quote jump, edit and delete", { timeout: 180_000 }, async () => {
  const { ana, ben, say } = await friends("T");
  const errors: string[] = [];
  await say(ana, "Early question: who has a drill?");
  for (let i = 1; i <= 18; i++) await say(ana, `Filler number ${i} to make the log scroll`);
  await say(ana, "Link https://example.com/drill?a=1 and <b>not bold</b>");

  const { ctx, page, cdp } = await openChat(ben);
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (msg) => { if (msg.type() === "error" && !/404/.test(msg.text())) errors.push(msg.text()); });
  const log = page.locator(".ak-room-log");
  await row(page, "Filler number 18").waitFor();
  assert.deepEqual(await page.evaluate(() => document.documentElement.clientWidth), 390);

  // Rows with a coloured bar and a coloured name, links clickable, text never HTML.
  const last = row(page, "not bold");
  assert.equal(await last.locator(".ak-room-text a").count(), 1);
  assert.equal(await last.locator(".ak-room-text a").getAttribute("href"), "https://example.com/drill?a=1");
  assert.equal(await last.locator(".ak-room-text b").count(), 0, "markup in a message stays text");
  assert.match((await last.locator(".ak-room-text").textContent()) ?? "", /<b>not bold<\/b>/);
  assert.equal(await last.locator(".ak-room-name").textContent(), `AnaT`);
  assert.notEqual(await last.locator(".ak-room-name").evaluate((el) => getComputedStyle(el).color), await last.locator(".ak-room-text").evaluate((el) => getComputedStyle(el).color));
  assert.equal(await page.locator(".ak-room-day").count() >= 1, true, "a day line");
  assert.equal(await page.locator(".ak-room-day").first().textContent(), "Today");
  assert.equal(await page.locator(".ak-room-react-btn").first().isVisible(), false, "no hover button on touch");

  // Hold a message: the bar has the seven emoji, Reply and Copy, and nothing else.
  await longPress(page, cdp, last);
  const bar = page.locator(".ak-room-bar");
  await bar.waitFor();
  assert.deepEqual(await bar.locator(".ak-room-pick").allTextContents(), ["👍", "❤️", "😂", "😮", "😢", "🔥", "😍"]);
  assert.deepEqual(await bar.locator(".ak-room-bar-actions button").allTextContents(), ["Reply", "Copy"]);
  assert.equal(await bar.getByText("Pin").count(), 0);
  assert.equal(await bar.getByText("+", { exact: true }).count(), 0);

  // A reaction shows a pill with count 1, mine highlighted, and tapping the pill toggles it off.
  // The first pick is a real touch tap, a moment after the finger of the long press let go.
  await page.waitForTimeout(450);
  await bar.locator(".ak-room-pick").first().tap();
  await bar.waitFor({ state: "detached" });
  const pill = last.locator(".ak-room-pill");
  await pill.waitFor();
  assert.equal((await pill.textContent())?.replace(/\s/g, ""), "👍1");
  assert.ok((await pill.getAttribute("class"))!.includes("is-mine"));
  await pill.click();
  await pill.waitFor({ state: "detached" });
  assert.equal(await last.locator(".ak-room-pill").count(), 0);

  // The bar closes on an outside tap, on Escape and on scroll.
  await longPress(page, cdp, last);
  await bar.waitFor();
  await page.locator(".ak-room-input").tap();
  await bar.waitFor({ state: "detached" });
  await page.locator(".ak-room-input").blur();
  await longPress(page, cdp, last);
  await bar.waitFor();
  await page.keyboard.press("Escape");
  await bar.waitFor({ state: "detached" });
  await longPress(page, cdp, last);
  await bar.waitFor();
  await page.waitForTimeout(700);
  await log.evaluate((el) => { el.scrollTop = el.scrollTop - 120; });
  await bar.waitFor({ state: "detached" });

  // Movement cancels a long press. The move is sideways: a vertical move in this emulation starts a page scroll
  // that jams the touch events of every later gesture.
  const spot = await fingerSpot(last);
  await touch(cdp, "touchStart", spot.x, spot.y);
  await touch(cdp, "touchMove", spot.x + 12, spot.y);
  await page.waitForTimeout(650);
  await touch(cdp, "touchEnd");
  assert.equal(await bar.count(), 0, "a moving finger does not open the bar");

  // Swipe right on the first message starts a reply: the preview names it, the X is 44 px and keeps the text.
  await log.evaluate((el) => { el.scrollTop = 0; });
  const original = await pinned(page, "Early question");
  await swipe(page, cdp, original, 110);
  const preview = page.locator(".ak-room-reply");
  await preview.waitFor();
  assert.match((await preview.textContent()) ?? "", /AnaT.*Early question: who has a drill\?/);
  const cancel = page.locator(".ak-room-reply-cancel");
  const size = (await cancel.boundingBox())!;
  assert.ok(size.width >= 44 && size.height >= 44, `the X is ${size.width} x ${size.height}`);
  await page.locator(".ak-room-input").fill("keep me");
  await cancel.tap();
  await preview.waitFor({ state: "detached" });
  assert.equal(await page.locator(".ak-room-input").inputValue(), "keep me");
  assert.equal(await row(page, "Early question").evaluate((el) => (el as HTMLElement).style.transform), "", "the row went back");

  // A short swipe is not a reply.
  await page.locator(".ak-room-input").blur();
  await swipe(page, cdp, original, 30);
  assert.equal(await preview.count(), 0);

  // Swipe again, send the reply, and the quote shows the original. Tapping the quote jumps back and flashes it.
  await swipe(page, cdp, original, 110);
  await preview.waitFor();
  await page.locator(".ak-room-input").fill("I do, the cordless one");
  await page.locator(".ak-room-send").click();
  await row(page, "I do, the cordless one").waitFor();
  const reply = await pinned(page, "I do, the cordless one");
  assert.equal(await reply.locator(".ak-room-name").textContent(), "You");
  assert.equal(await preview.count(), 0, "the preview goes with the send");
  const quote = reply.locator(".ak-room-quote");
  assert.match((await quote.textContent()) ?? "", /AnaT.*Early question/);
  await page.waitForFunction(() => { const l = document.querySelector(".ak-room-log")!; return l.scrollHeight - l.scrollTop - l.clientHeight < 80; });
  assert.equal(await original.evaluate((el) => el.getBoundingClientRect().bottom <= document.querySelector(".ak-room-log")!.getBoundingClientRect().top), true, "the original is scrolled out of view");
  await quote.click();
  await page.waitForFunction(() => {
    const target = [...document.querySelectorAll(".ak-room-msg")].find((el) => el.textContent?.includes("Early question"))!;
    const l = document.querySelector(".ak-room-log")!.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    return target.classList.contains("is-flash") && r.top >= l.top && r.bottom <= l.bottom;
  });

  // Edit my own message: inline Save and Cancel, then the edited mark.
  await reply.getByRole("button", { name: "Edit" }).click();
  const area = reply.locator(".ak-room-edit-input");
  await area.fill("I do, the red one");
  await reply.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await reply.locator(".ak-room-edit-input").count(), 0);
  assert.equal(await reply.locator(".ak-room-edited").count(), 0, "cancel changes nothing");
  await reply.getByRole("button", { name: "Edit" }).click();
  await reply.locator(".ak-room-edit-input").fill("I do, the red one");
  await reply.getByRole("button", { name: "Save" }).click();
  const edited = reply;
  await edited.locator(".ak-room-edited").waitFor();
  assert.equal(await edited.locator(".ak-room-text").textContent(), "I do, the red one");
  assert.equal(await edited.locator(".ak-room-edited").textContent(), "edited");
  assert.equal(await edited.locator(".ak-room-quote").count(), 1, "the quote stays");

  // On touch, Enter in the composer is a new line, not a send.
  const input = page.locator(".ak-room-input");
  await input.fill("one");
  await input.press("Enter");
  await input.type("two");
  assert.equal(await input.inputValue(), "one\ntwo");
  await input.fill("");

  // Delete asks first and leaves "Message deleted". The harness accepts every dialog, so this test answers its own.
  ctx.removeAllListeners("dialog");
  let asked = "";
  page.once("dialog", (dialog) => { asked = dialog.message(); void dialog.dismiss(); });
  await edited.getByRole("button", { name: "Delete" }).click();
  await page.waitForTimeout(200);
  assert.match(asked, /Delete this message/);
  assert.equal(await page.getByText("Message deleted").count(), 0, "dismissing keeps it");
  page.once("dialog", (dialog) => void dialog.accept());
  await edited.getByRole("button", { name: "Delete" }).click();
  await page.getByText("Message deleted").waitFor();
  assert.equal(await page.getByText("I do, the red one").count(), 0);
  assert.equal(await page.locator(".ak-room-msg.is-deleted .ak-room-pill, .ak-room-msg.is-deleted .ak-room-own").count(), 0);

  const fit = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  assert.equal(fit.scroll, fit.client, "no horizontal scroll");
  assert.deepEqual(errors, []);
  await ctx.close();
});

/** The group id of the only group a person is in. */
async function friendsGroup(token: string): Promise<string> {
  return (await call("GET", "/api/groups", token)).groups[0].id;
}

test("chat room: two people see each other's reactions, edits and deletes by polling", { timeout: 120_000 }, async () => {
  const { ana, ben, say } = await friends("P");
  await say(ana, "Poll me please");
  const anaView = await openChat(ana);
  const benView = await openChat(ben);
  const target = row(benView.page, "Poll me please");
  await target.waitFor();

  // Ben reacts on a phone (long press), Ana's open chat shows the pill with a count of 1, not mine.
  await longPress(benView.page, benView.cdp, target);
  await benView.page.locator(".ak-room-pick").nth(1).click();
  const seen = row(anaView.page, "Poll me please").locator(".ak-room-pill");
  await seen.waitFor({ timeout: 15_000 });
  assert.equal((await seen.textContent())?.replace(/\s/g, ""), "❤️1");
  assert.ok(!(await seen.getAttribute("class"))!.includes("is-mine"));

  // Ana writes, edits and deletes, and Ben sees the edited mark, the new words and then the deleted line.
  const hers = await say(ana, "Ana wrote this");
  await row(benView.page, "Ana wrote this").waitFor({ timeout: 15_000 });
  const group = await friendsGroup(ana);
  await call("PATCH", `/api/groups/${group}/chat/messages/${hers.id}`, ana, { text: "Ana changed this" });
  await row(benView.page, "Ana changed this").locator(".ak-room-edited").waitFor({ timeout: 15_000 });
  await call("DELETE", `/api/groups/${group}/chat/messages/${hers.id}`, ana);
  await benView.page.locator(".ak-room-msg.is-deleted").waitFor({ timeout: 15_000 });
  assert.equal(await benView.page.getByText("Ana changed this").count(), 0);
  await anaView.ctx.close();
  await benView.ctx.close();
});

test("chat room on a desktop: Enter sends, Shift+Enter breaks the line, the hover button opens the bar, Enter saves an edit", { timeout: 120_000 }, async () => {
  const { ben, say, ana } = await friends("D");
  await say(ana, "Desktop hello");
  const { ctx, page } = await openChat(ben, { isMobile: false, hasTouch: false, viewport: { width: 1000, height: 800 }, userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36" });
  const input = page.locator(".ak-room-input");
  await input.fill("first line");
  await input.press("Shift+Enter");
  await input.type("second line");
  assert.equal(await input.inputValue(), "first line\nsecond line");
  assert.equal(await page.locator(".ak-room-msg", { hasText: "second line" }).count(), 0, "Shift+Enter did not send");
  await input.press("Enter");
  await row(page, "second line").waitFor();
  const mine = await pinned(page, "second line");
  assert.equal(await input.inputValue(), "");
  assert.equal(await mine.locator(".ak-room-text").textContent(), "first line\nsecond line");

  // The react button shows on hover. Escape closes the bar. Picking an emoji makes a pill.
  const theirs = row(page, "Desktop hello");
  const button = theirs.locator(".ak-room-react-btn");
  await theirs.hover();
  await button.click();
  await page.locator(".ak-room-bar").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".ak-room-bar").waitFor({ state: "detached" });
  await theirs.hover();
  await button.click();
  await page.getByRole("button", { name: "React 😂" }).click();
  await theirs.locator(".ak-room-pill").waitFor();
  assert.equal((await theirs.locator(".ak-room-pill").textContent())?.replace(/\s/g, ""), "😂1");
  await theirs.locator(".ak-room-pill").click();
  await theirs.locator(".ak-room-pill").waitFor({ state: "detached" });

  // Reply from the bar, then Escape-free cancel with the X.
  await theirs.hover();
  await button.click();
  await page.locator(".ak-room-act-reply").click();
  await page.locator(".ak-room-reply").waitFor();
  await page.locator(".ak-room-reply-cancel").click();
  await page.locator(".ak-room-reply").waitFor({ state: "detached" });

  // Edit: Escape cancels, Enter saves.
  await mine.hover();
  await mine.getByRole("button", { name: "Edit" }).click();
  await mine.locator(".ak-room-edit-input").fill("changed");
  await mine.locator(".ak-room-edit-input").press("Escape");
  assert.equal(await mine.locator(".ak-room-edit-input").count(), 0);
  assert.equal(await mine.locator(".ak-room-text").textContent(), "first line\nsecond line");
  await mine.getByRole("button", { name: "Edit" }).click();
  await mine.locator(".ak-room-edit-input").fill("changed");
  await mine.locator(".ak-room-edit-input").press("Enter");
  await row(page, "changed").locator(".ak-room-edited").waitFor();
  await ctx.close();
});

/** Relative luminance contrast of two computed colours: "rgb(r, g, b)" or "color(srgb r g b)" (parts 0 to 1). */
function contrast(a: string, b: string): number {
  const lum = (css: string) => {
    const scale = css.startsWith("color(srgb") ? 255 : 1;
    const [r, g, bl] = (css.match(/[\d.]+/g) ?? ["0", "0", "0"]).slice(0, 3).map((n) => {
      const c = (Number(n) * scale) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

for (const scheme of ["dark", "light"] as const) {
  test(`chat room in ${scheme} mode: names, text, times, pills, quotes and the composer are readable`, { timeout: 120_000 }, async () => {
    const { ana, ben, say, group } = await friends(scheme === "dark" ? "K" : "L");
    const first = await say(ana, "Readable text");
    await call("POST", `/api/groups/${group.id}/chat`, ben, { text: "My reply", replyTo: first.id });
    const { ctx, page } = await openChat(ben, { colorScheme: scheme });
    await row(page, "My reply").waitFor();
    const reactions = await call("POST", `/api/groups/${group.id}/chat/messages/${first.id}/reactions`, ben, { emoji: "🔥" });
    assert.equal(reactions.reactions[0].mine, true);
    await page.locator(".ak-room-pill").waitFor({ timeout: 15_000 });
    const bg = await page.locator(".ak-room").evaluate((el) => getComputedStyle(el).backgroundColor);
    const checks: [string, string, number][] = [
      [".ak-room-text", "text", 4.5],
      [".ak-room-name", "name", 4.5],
      [".ak-room-time", "time", 4.5],
      [".ak-room-quote strong", "quote name", 4.5],
      [".ak-room-quote span", "quote text", 4.5],
      [".ak-room-action", "Edit and Delete", 4.5],
    ];
    for (const [selector, label, min] of checks) {
      const color = await page.locator(selector).first().evaluate((el) => getComputedStyle(el).color);
      assert.ok(contrast(color, bg) >= min, `${scheme} ${label}: ${color} on ${bg} is ${contrast(color, bg).toFixed(2)}`);
    }
    // Text on a filled control: the pill on its own fill and the composer field.
    for (const [selector, label] of [[".ak-room-pill", "pill"], [".ak-room-input", "composer"]] as const) {
      const [color, fill] = await page.locator(selector).first().evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
      assert.ok(contrast(color, fill) >= 4.5, `${scheme} ${label}: ${color} on ${fill}`);
    }
    const send = await page.locator(".ak-room-send").evaluate((el) => { el.removeAttribute("disabled"); return [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]; });
    assert.ok(contrast(send[0], send[1]) >= 4.5, `${scheme} Send pill: ${send[0]} on ${send[1]}`);
    const placeholder = await page.locator(".ak-room-input").evaluate((el) => getComputedStyle(el, "::placeholder").color);
    assert.ok(contrast(placeholder, await page.locator(".ak-room-input").evaluate((el) => getComputedStyle(el).backgroundColor)) >= 4.5, `${scheme} placeholder ${placeholder}`);
    await ctx.close();
  });
}
