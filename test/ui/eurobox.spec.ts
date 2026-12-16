import assert from "node:assert/strict";
import test from "node:test";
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

for (const scheme of ["light", "dark"] as const) {
  test(`Shelf shows tiles as Eurobox inserts on a shelf in ${scheme} mode`, { timeout: 60_000 }, async () => {
    const lena = await call("POST", "/api/auth/start", null, { name: "Lena", email: "lena@example.com" });
    const { group } = await call("POST", "/api/groups", lena.token, { name: "WG Lissabon" });
    for (const name of ["Cordless drill", "2-person tent", "Aluminium ladder"]) {
      await call("POST", "/api/items", lena.token, { name, note: "", donation: null, groupIds: [group.id], lendable: true });
    }
    const ctx = await loaner.phone({ colorScheme: scheme });
    await ctx.addInitScript((t) => localStorage.setItem("loaner_token", t), lena.token);
    await skipWhatsNew(ctx);
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${loaner.baseUrl}/`);
    await openShelfLoose(page);
    await page.locator("[data-shelf] button.tile").first().waitFor();

    assert.equal(await page.locator("[data-shelf]").count(), 1, "one shelf");
    const tiles = page.locator("[data-shelf] button.tile");
    assert.equal(await tiles.count(), 3, "every tile is inside the shelf");
    for (let i = 0; i < 3; i++) {
      const tile = tiles.nth(i);
      for (const part of ["[data-insert-rim]", "[data-insert-bin]", "[data-insert-label]"]) {
        assert.equal(await tile.locator(part).count(), 1, `tile ${i} has ${part}`);
      }
      assert.ok(await tile.getAttribute("data-item"), "the tile keeps data-item");
      assert.ok(await tile.locator("[data-insert-label] .name").textContent(), "the name sits on the label strip");
    }
    await page.locator("[data-shelf] button.tile[data-item]", { hasText: "2-person tent" }).waitFor();

    const look = await page.evaluate(() => {
      const root = document.documentElement;
      const shelfEl = getComputedStyle(document.querySelector("[data-shelf]")!, "::before");
      const labelEl = getComputedStyle(document.querySelector("[data-insert-label]")!);
      const crateEl = getComputedStyle(document.querySelector(".insert")!);
      return {
        post: shelfEl.backgroundColor,
        label: labelEl.backgroundColor,
        crate: crateEl.backgroundImage,
        board: getComputedStyle(root).getPropertyValue("--shelf-board").trim(),
        overflow: root.scrollWidth > root.clientWidth,
      };
    });
    assert.equal(look.board, scheme === "light" ? "#d9c7a3" : "#6b5a3e");
    assert.equal(look.post, scheme === "light" ? "rgb(143, 150, 155)" : "rgb(75, 81, 87)");
    assert.match(look.crate, /repeating-linear-gradient/, "the side walls have ribs");
    assert.match(look.crate, /linear-gradient\(/, "the body is a plastic gradient");
    assert.notEqual(look.label, "rgba(0, 0, 0, 0)", "the label strip has a paper fill");
    assert.equal(look.overflow, false, "no sideways scroll at 390px");
    await ctx.close();
  });
}
