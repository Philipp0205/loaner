import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import { dropExamples, useLoaner } from "./harness.js";
import { skipWhatsNew } from "./whats-new-seen.js";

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
  const page = await ctx.newPage();
  return { token: made.token, ctx, page };
}

test("Shelf: loose inserts sit in one virtual Loose stuff crate after the real boxes, and a request works from it", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const ben = await person("Ben");
  const { group } = await call("POST", "/api/groups", ana.token, { name: "Flat" });
  dropExamples(loaner.db);
  await call("POST", `/api/invites/${group.inviteCode}/join`, ben.token);
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Raclette box", color: "yellow", lendable: true, groupIds: [group.id] })).box;
  const grill = (await call("POST", "/api/items", ana.token, { name: "Grill", lendable: true, groupIds: [group.id] })).item.id;
  await call("PUT", `/api/items/${grill}/box`, ana.token, { boxId: box.id });
  for (const name of ["Lamp", "Ladder", "Rope"]) await call("POST", "/api/items", ana.token, { name, lendable: true, groupIds: [group.id] });

  await ben.page.goto(`${loaner.baseUrl}/app#/shelf`);
  const crates = ben.page.locator("button.crate-tile");
  await crates.nth(1).waitFor();
  assert.equal(await crates.count(), 2, "one real box and one virtual crate");
  assert.equal(await crates.nth(0).getAttribute("data-box") !== null, true, "the real box comes first");
  const virtual = ben.page.locator("[data-virtual-box]");
  assert.equal(await virtual.count(), 1);
  assert.equal(await virtual.evaluate((el) => el === el.parentElement?.lastElementChild || el.parentElement?.parentElement?.lastElementChild === el.parentElement), true, "it comes last");
  assert.equal(await virtual.getAttribute("aria-label"), "Loose stuff, 3 inserts");
  assert.equal(await virtual.getAttribute("data-color"), "gray");
  assert.equal(await virtual.getAttribute("data-box"), null, "no box id");
  assert.match((await virtual.locator("svg").textContent()) ?? "", /Loose stuff[\s\S]*3 inserts/);
  assert.equal(await ben.page.locator("[data-loose], button.tile").count(), 0, "no loose heading and no loose tiles");

  await virtual.click();
  await ben.page.waitForFunction(() => location.hash === "#/shelf/loose");
  await ben.page.getByRole("heading", { level: 1, name: "Loose stuff" }).waitFor();
  await ben.page.locator("[data-inside]").waitFor();
  assert.deepEqual((await ben.page.locator("[data-slot] .slot-name").allTextContents()).sort(), ["Ladder", "Lamp", "Rope"]);
  assert.match(await ben.page.locator("[data-box-count]").innerText(), /3 inserts/);
  assert.equal(await ben.page.locator("[data-borrow-box], [data-box-label], [data-box-rename], [data-box-delete], [data-save-lend], [data-bar]").count(), 0, "no whole-box borrow, QR label, rename, delete or lend switch");
  assert.ok(!(await ben.page.locator("main").innerText()).includes("Loan history"), "no loan history");

  for (const [scheme, background, color] of [
    ["light", "rgb(0, 0, 0)", "rgb(255, 255, 255)"],
    ["dark", "rgb(16, 35, 56)", "rgb(120, 174, 232)"],
  ] as const) {
    await ben.page.emulateMedia({ colorScheme: scheme });
    for (const selector of ['[data-box-filter="all"]', "[data-slot-borrow]"]) {
      const colors = await ben.page.locator(selector).first().evaluate((el) => {
        const style = getComputedStyle(el);
        return [style.backgroundColor, style.color];
      });
      assert.deepEqual(colors, [background, color], `${scheme}: ${selector}`);
    }
  }

  await ben.page.locator("[data-slot-borrow]").first().click();
  await ben.page.locator("#req-message").fill("For Saturday");
  await ben.page.getByRole("button", { name: "Send request" }).click();
  await ben.page.getByText("Your requests").waitFor();
  const outgoing = (await call("GET", "/api/requests?role=outgoing", ben.token)).requests;
  assert.equal(outgoing.length, 1, "one request, for one insert");
  assert.ok(!outgoing[0].box, "not a whole-box request");

  await ana.ctx.close();
  await ben.ctx.close();
});

test("Shelf: no loose inserts means no virtual crate, and a virtual id is not an API box", { timeout: 120_000 }, async () => {
  const ana = await person("Ana");
  const { group } = await call("POST", "/api/groups", ana.token, { name: "Flat" });
  dropExamples(loaner.db);
  const box = (await call("POST", "/api/boxes", ana.token, { name: "Tools", lendable: true, groupIds: [group.id] })).box;
  const saw = (await call("POST", "/api/items", ana.token, { name: "Saw", lendable: true, groupIds: [group.id] })).item.id;
  await call("PUT", `/api/items/${saw}/box`, ana.token, { boxId: box.id });
  await ana.page.goto(`${loaner.baseUrl}/app#/shelf`);
  await ana.page.locator("button.crate-tile").waitFor();
  assert.equal(await ana.page.locator("[data-virtual-box]").count(), 0);

  for (const id of ["loose", "virtual", "shelf-loose"]) {
    const res = await fetch(`${loaner.baseUrl}/api/boxes/${id}`, { headers: { authorization: `Bearer ${ana.token}` } });
    assert.equal(res.status, 404, `GET /api/boxes/${id}`);
  }
  await ana.ctx.close();
});

test("Cellar: each shelf with loose inserts has a virtual crate whose screen keeps the tag, Open, Edit and Pause", { timeout: 120_000 }, async () => {
  const mona = await person("Mona");
  const { group } = await call("POST", "/api/groups", mona.token, { name: "Flat" });
  const garage = (await call("POST", "/api/shelves", mona.token, { name: "Garage" })).shelf;
  await call("POST", "/api/shelves", mona.token, { name: "Empty shelf" });
  await call("POST", "/api/items", mona.token, { name: "Tent pegs" });
  await call("POST", "/api/items", mona.token, { name: "Hammer", lendable: true, groupIds: [group.id], shelfId: garage.id });

  await mona.page.goto(`${loaner.baseUrl}/app#/mine`);
  const virtual = mona.page.locator("[data-virtual-box]");
  await virtual.nth(1).waitFor();
  assert.equal(await virtual.count(), 2, "one per shelf that has loose inserts, none for the empty shelf");
  assert.equal(await mona.page.locator("section.cellar-shelf", { hasText: "Empty shelf" }).locator("[data-virtual-box]").count(), 0);
  const inGarage = mona.page.locator(`section[data-shelf-id="${garage.id}"] [data-virtual-box]`);
  assert.equal(await inGarage.getAttribute("aria-label"), "Loose stuff, 1 insert");

  await inGarage.click();
  await mona.page.waitForFunction((id) => location.hash === `#/mine/shelf/${id}/loose`, garage.id);
  await mona.page.getByRole("heading", { level: 1, name: "Loose stuff" }).waitFor();
  const card = mona.page.locator("article.card", { hasText: "Hammer" });
  await card.waitFor();
  assert.equal(await mona.page.locator("article.card").count(), 1, "only this shelf's loose inserts");
  await card.locator("[data-lend-tag='lendable']").waitFor();
  assert.equal(await card.getByRole("button", { name: "Open" }).count(), 1);
  assert.equal(await card.getByRole("button", { name: "Edit" }).count(), 1);
  await card.getByRole("button", { name: "Pause" }).click();
  await card.getByRole("button", { name: "Make available" }).waitFor();
  assert.equal(await mona.page.locator("[data-box-label], [data-box-rename], [data-box-delete], [data-borrow-box], [data-bar]").count(), 0, "no QR label, rename, delete or whole-box borrow");

  await card.getByRole("button", { name: "Edit" }).click();
  await mona.page.getByRole("heading", { level: 1 }).first().waitFor();
  assert.match(mona.page.url(), /#\/mine\/edit\//);

  // The private one on the first shelf shows the Private tag on its own screen.
  await mona.page.goto(`${loaner.baseUrl}/app#/mine`);
  await mona.page.locator("[data-virtual-box]").first().click();
  await mona.page.locator("article.card", { hasText: "Tent pegs" }).locator("[data-lend-tag='private']").waitFor();
  await mona.ctx.close();
});
