import assert from "node:assert/strict";
import test from "node:test";

const { pickOutcome } = (await import(new URL("../public/photos/pure.js", import.meta.url).href)) as {
  pickOutcome: (files: unknown[], have: number, max?: number) => { kept: unknown[]; notice: string };
};

test("pickOutcome keeps everything that fits with no notice", () => {
  assert.deepEqual(pickOutcome(["a", "b"], 2), { kept: ["a", "b"], notice: "" });
  assert.deepEqual(pickOutcome([], 0), { kept: [], notice: "" });
});

test("pickOutcome trims to the room left and says some were left out", () => {
  assert.deepEqual(pickOutcome(["a", "b", "c"], 4), { kept: ["a", "b"], notice: "onlySome" });
});

test("pickOutcome says full when nothing fits", () => {
  assert.deepEqual(pickOutcome(["a"], 6), { kept: [], notice: "full" });
});
