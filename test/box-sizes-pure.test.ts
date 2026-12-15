import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { crateSvg } from "../public/boxes/crate.js";
// @ts-expect-error plain browser module without types
import { labelHitArea, slotColumns } from "../public/boxes/pure.js";
// @ts-expect-error plain browser module without types
import { BOX_SIZES, DEFAULT_SIZE, crateLayout, footprintDepth, footprintRatio, labelRect, lengthOfSize, lidBand, nameChars, shapePx, sizeInfo, sizeLengths, sizeRows, sizeScale, sizesOfLength, sizeText, textSize, topColumns } from "../public/boxes/sizes.js";

const norm = (svg: string) => svg.replace(/c\d+/g, "cN");
const today = JSON.parse(fs.readFileSync(new URL("./fixtures/crate-default.json", import.meta.url), "utf8")) as { light: string; dark: string };

test("sizes: length helpers list the lengths, the four sizes of a length and the length of an id", () => {
  assert.deepEqual(sizeLengths(), ["60x40", "40x30", "30x20"]);
  assert.deepEqual(sizesOfLength("40x30").map((s: { id: string }) => s.id), ["40x30x12", "40x30x17", "40x30x22", "40x30x32"]);
  assert.deepEqual(sizesOfLength("nope"), []);
  assert.equal(lengthOfSize("30x20x32"), "30x20");
  assert.equal(lengthOfSize(null), "60x40");
  assert.equal(lengthOfSize("bad"), "60x40");
});

test("sizes: the default draws exactly like the original crate", () => {
  assert.equal(norm(crateSvg({ color: "blue", dark: false, name: "Tools", count: 3 })), today.light);
  assert.equal(norm(crateSvg({ color: "gray", dark: true, name: "A much longer box name here", count: 1 })), today.dark);
  assert.equal(norm(crateSvg({ color: "blue", name: "Tools", count: 3, size: DEFAULT_SIZE, anchor: "bottom" })), today.light, "bottom anchor too");
  assert.equal(norm(crateSvg({ color: "blue", name: "Tools", count: 3, size: null as unknown as string })), today.light, "null reads as default");
});

test("sizes: factors are L/60 and H/22, and the picture is 288 x 196 scaled", () => {
  assert.deepEqual(sizeScale("60x40x22"), { sx: 1, sy: 1 });
  assert.deepEqual(sizeScale("30x20x12"), { sx: 0.5, sy: 12 / 22 });
  assert.equal(sizeScale("40x30x32").sy, 32 / 22);
  assert.equal(sizeInfo("nope").id, DEFAULT_SIZE);
  assert.equal(sizeInfo(null).id, DEFAULT_SIZE);
  assert.equal(sizeText("40x30x17"), "40 \u00d7 30 \u00d7 17");
  assert.deepEqual(sizeRows().map((r: { key: string; sizes: unknown[] }) => [r.key, r.sizes.length]), [["60x40", 4], ["40x30", 4], ["30x20", 4]]);
});

test("sizes: the frame is 300 wide; the box page frame follows the picture, racks share a common frame", () => {
  for (const s of BOX_SIZES) {
    const layout = crateLayout(s.id);
    assert.equal(layout.frameWidth, 300);
    assert.ok(Math.abs(layout.frameHeight - (8 + 196 * layout.sy + 6)) < 0.01, `${s.id} top frame follows the picture`);
    assert.equal(layout.top, 8, "top anchor hangs from the rim line");
    const bottom = crateLayout(s.id, "bottom");
    if (s.height === 32) assert.ok(Math.abs(bottom.frameHeight - (210 + 196 * (32 / 22 - 1))) < 0.01, s.id);
    else assert.equal(bottom.frameHeight, 210, s.id);
    assert.ok(Math.abs(bottom.top + 196 * bottom.sy + 6 - bottom.frameHeight) < 0.01, `${s.id} stands on the bottom line`);
    assert.ok(bottom.top >= 7.9, `${s.id} fits the frame`);
    const svg = crateSvg({ size: s.id, name: "A", count: 1 });
    assert.match(svg, new RegExp(`viewBox="0 0 300 ${layout.frameHeight}"`));
    assert.equal(svg.includes("<g transform="), !layout.isDefault);
  }
});

test("sizes: the label slot stays on the crate and text never shrinks below the readable minimum", () => {
  for (const s of BOX_SIZES) {
    for (const anchor of ["top", "bottom"]) {
      const area = labelHitArea(s.id, anchor);
      const layout = crateLayout(s.id, anchor);
      const rect = labelRect(s.id, anchor);
      assert.ok(rect.x >= 6 && rect.x + rect.width <= 294, `${s.id} ${anchor} inside x`);
      assert.ok(rect.y >= layout.top && rect.y + rect.height <= layout.top + 196 * layout.sy, `${s.id} ${anchor} inside the picture`);
      assert.ok(area.left + area.width <= 100 && area.top + area.height <= 100, `${s.id} ${anchor} percentages`);
    }
  }
  assert.deepEqual(labelHitArea(), { left: 28.67, top: 46.67, width: 42.67, height: 35.24 });
  assert.equal(textSize(20, 0.5, 11), 11);
  assert.equal(textSize(20, 1, 11), 20);
  assert.equal(nameChars(1), 20);
  assert.equal(nameChars(0.5), 10);
});

test("sizes: top view ratio and columns", () => {
  assert.equal(footprintRatio("60x40x22"), "60 / 40");
  assert.equal(footprintRatio("40x30x12"), "40 / 30");
  for (const n of [0, 1, 2, 5, 6]) assert.equal(slotColumns(n), 2);
  assert.equal(slotColumns(7), 3);
  assert.equal(topColumns(7, "40x30x22"), 3);
  assert.equal(topColumns(7, "30x20x22"), 2);
  assert.equal(topColumns(1, "30x20x22"), 1);
  assert.equal(topColumns(3, "30x20x12"), 2);
});

test("sizes: picker shapes follow the real proportions", () => {
  const big = shapePx("60x40x32");
  const small = shapePx("30x20x12");
  assert.equal(big.width / small.width, 2);
  assert.ok(big.height > small.height);
  assert.equal(shapePx("60x40x22").width, 66);
  assert.ok(shapePx("30x20x12").height >= 13);
  assert.equal(lidBand("60x40x22"), null);
  const lid = lidBand("30x20x32");
  assert.ok(lid && lid.width === 144 && lid.left === 78, "the lid is as wide as the narrow crate and centered");
  assert.equal(footprintDepth("40x30x12"), 0.75);
});
