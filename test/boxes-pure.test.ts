import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { crateSvg } from "../public/boxes/crate.js";
// @ts-expect-error plain browser module without types
import { BOX_COLORS, PALETTES, allBoxes, boxSavePlan, escapeXml, insertCount, labelHitArea, labelHitStyle, labelText, palette, placeholderLetter, slotColumns } from "../public/boxes/pure.js";
// @ts-expect-error plain browser module without types
import { canDeleteShelf } from "../public/cellar/pure.js";

test("boxes pure: seven colors, each with a light and a dark palette", () => {
  assert.deepEqual(BOX_COLORS, ["gray", "blue", "red", "green", "yellow", "black", "natural"]);
  for (const color of BOX_COLORS) {
    for (const set of [PALETTES.light, PALETTES.dark]) {
      assert.deepEqual(Object.keys(set[color]).sort(), ["alpha", "edge", "hi", "low", "mid", "rib", "ribHi", "top"], color);
    }
  }
  assert.ok(PALETTES.light.natural.alpha < 1, "natural is translucent");
  assert.equal(palette("nope", false), PALETTES.light.gray, "an unknown color falls back to gray");
});

test("boxes pure: the crate svg escapes the name, takes the color and dark flag, and shows the count", () => {
  const svg = crateSvg({ color: "blue", dark: false, name: `<script>alert("x")</script> & Co`, count: 6 });
  assert.ok(!svg.includes("<script>"), "user text is escaped");
  assert.ok(svg.includes("&lt;script&gt;") && svg.includes("&amp; Co"));
  assert.ok(svg.includes("6 inserts"));
  assert.ok(svg.includes(PALETTES.light.blue.mid));
  assert.ok(crateSvg({ color: "blue", dark: true, name: "A", count: 1 }).includes(PALETTES.dark.blue.mid));
  assert.ok(crateSvg({ color: "black", name: "A", count: 1 }).includes("#fbfaf5"), "the label stays cream");
  assert.ok(crateSvg({ color: "black", dark: true, name: "A", count: 1 }).includes("#b9b5a8"), "cream in the dark scheme too");
  const ids = [crateSvg({ name: "A" }), crateSvg({ name: "A" })].map((s) => /id="body(c\d+)"/.exec(s)?.[1]);
  assert.notEqual(ids[0], ids[1], "gradient ids are unique per crate");
});

test("boxes pure: helpers", () => {
  assert.equal(escapeXml(`a&b<c>"d'`), "a&amp;b&lt;c&gt;&quot;d&#39;");
  assert.equal(insertCount(1), "1 insert");
  assert.equal(insertCount(0), "0 inserts");
  assert.equal(labelText("x".repeat(30)).length, 20);
  assert.equal(labelText("Camping"), "Camping");
  assert.deepEqual(allBoxes([{ id: "s", name: "Shelf", boxes: [{ id: "b", name: "Box" }] }]), [{ id: "b", name: "Box", shelfId: "s", shelfName: "Shelf" }]);
  assert.deepEqual(boxSavePlan(null, ""), { box: "keep", sendShelf: true });
  assert.deepEqual(boxSavePlan("b", "b"), { box: "keep", sendShelf: false });
  assert.deepEqual(boxSavePlan("b", ""), { box: null, sendShelf: true });
  assert.deepEqual(boxSavePlan(null, "b"), { box: "b", sendShelf: false });
  assert.equal(canDeleteShelf({ inserts: [], boxes: [{ id: "b" }] }, [1, 2]), false, "a shelf with a box stays");
  assert.equal(canDeleteShelf({ inserts: [], boxes: [] }, [1, 2]), true);
});

test("label hit area: percentages that match the label slot drawn in the crate svg", () => {
  const area = labelHitArea();
  assert.deepEqual(area, { left: 28.67, top: 46.67, width: 42.67, height: 35.24 });
  const svg = crateSvg({ name: "A", count: 0 });
  const [, x, y, w, h] = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" rx="4"/.exec(svg)!.map(Number);
  assert.ok(Math.abs(area.left - (x / 300) * 100) < 0.01 && Math.abs(area.top - (y / 210) * 100) < 0.01);
  assert.ok(Math.abs(area.width - (w / 300) * 100) < 0.01 && Math.abs(area.height - (h / 210) * 100) < 0.01);
  assert.ok(area.left + area.width < 100 && area.top + area.height < 100, "inside the crate");
  assert.equal(labelHitStyle(), "left: 28.67%; top: 46.67%; width: 42.67%; height: 35.24%");
});

test("photo bins: 2 columns up to 6 inserts, 3 above, and the placeholder letter", () => {
  for (const n of [0, 1, 2, 5, 6]) assert.equal(slotColumns(n), 2, `${n} inserts`);
  assert.equal(slotColumns(7), 3);
  assert.equal(placeholderLetter("  tent"), "T");
  assert.equal(placeholderLetter("\u00e4xt"), "\u00c4");
  assert.equal(placeholderLetter(""), "?");
});
