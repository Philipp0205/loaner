import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { CODE_ALPHABET, PER_PAGE, canBorrowWhole, cameraProblem, fitSize, isCodeShape, lineCount, normalizeCode, pages, readsQr, ticked, toggled, tokenFromScan } from "../public/labels/pure.js";
// @ts-expect-error plain browser module without types
import { LABELS_COPY } from "../public/labels/copy.js";

const ORIGIN = "https://www.loanso.me";
const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";

test("codes: normalised the way the server does, and the shape check uses the look-alike free alphabet", () => {
  assert.equal(normalizeCode(" k7m-2qx "), "K7M2QX");
  assert.equal(normalizeCode(null), "");
  assert.ok(isCodeShape("K7M2QX") && isCodeShape("k7m 2qx") && isCodeShape("K7M-2QX"));
  for (const bad of ["K7M2Q", "K7M2QXX", "K7M2Q0", "K7M2QO", "K7M2Q1", "K7M2QI", "K7M2QL", "", "K7M2Q!"]) assert.equal(isCodeShape(bad), false, bad);
  assert.equal(CODE_ALPHABET.length, 31);
  assert.ok(!/[01OIL]/.test(CODE_ALPHABET));
});

test("scan: only a URL of this origin with #/b/<token> is a label", () => {
  assert.equal(tokenFromScan(`${ORIGIN}/app#/b/${TOKEN}`, ORIGIN), TOKEN);
  assert.equal(tokenFromScan(`${ORIGIN}/#/b/${TOKEN}`, ORIGIN), TOKEN);
  for (const bad of [`https://evil.example/app#/b/${TOKEN}`, `http://www.loanso.me/app#/b/${TOKEN}`, `${ORIGIN}/app#/box/${TOKEN}`, `${ORIGIN}/app#/b/`, `${ORIGIN}/app#/b/short`, `${ORIGIN}/app#/b/${TOKEN}/x`, "K7M2QX", "", "not a url"]) {
    assert.equal(tokenFromScan(bad, ORIGIN), null, bad);
  }
});

test("scan support: the detector must list qr_code (or not say, in which case it is tried)", () => {
  assert.equal(readsQr(["qr_code", "ean_13"]), true);
  assert.equal(readsQr(null), true);
  assert.equal(readsQr(["ean_13"]), false);
  assert.equal(readsQr([]), false);
  assert.equal(cameraProblem({ name: "NotAllowedError" }), "permission");
  assert.equal(cameraProblem({ name: "SecurityError" }), "permission");
  assert.equal(cameraProblem({ name: "NotFoundError" }), "none");
  assert.equal(cameraProblem(null), "none");
});

test("fitSize: keeps the base when the word fits, scales down linearly, never below the minimum", () => {
  assert.equal(fitSize(30, 100, 120, 18), 30, "fits");
  assert.equal(fitSize(30, 120, 120, 18), 30, "exactly fits");
  assert.equal(fitSize(30, 200, 100, 18), 18, "half would be 15, clamped to the minimum");
  assert.equal(fitSize(30, 150, 100, 18), 20, "scaled to fit");
  assert.equal(fitSize(30, 1000, 100, 18), 18, "far too wide stays at the minimum");
});

test("lineCount: greedy wrapping by measured width, a too wide word is one line", () => {
  const width = (text: string) => text.length * 10;
  assert.equal(lineCount([], width, 100), 0);
  assert.equal(lineCount(["Tools"], width, 100), 1);
  assert.equal(lineCount(["a", "b", "c"], width, 100), 1, "all fit on one line");
  assert.equal(lineCount(["aaaaaa", "bbbbbb", "cc"], width, 100), 2);
  assert.equal(lineCount(["aaaaaaaaaaaaaaa", "b"], width, 100), 2, "a wide word takes its own line");
  assert.equal(lineCount(["aaaaaaaa", "bbbbbbbb", "cccccccc", "dddddddd"], width, 100), 4);
});

test("sticker sheet: eight per A4 page, ticking and borrowing rules", () => {
  const boxes = Array.from({ length: 19 }, (_, i) => ({ id: `b${i}` }));
  assert.equal(PER_PAGE, 8);
  assert.deepEqual(pages(boxes).map((page: unknown[]) => page.length), [8, 8, 3]);
  assert.deepEqual(pages([]), []);
  const some = toggled(new Set(["b1"]), "b2");
  assert.deepEqual([...some], ["b1", "b2"]);
  assert.deepEqual([...toggled(some, "b1")], ["b2"]);
  assert.deepEqual(ticked(boxes, new Set(["b5", "b2"])).map((box: { id: string }) => box.id), ["b2", "b5"], "list order, not tick order");
  assert.equal(canBorrowWhole({ mine: false, lendable: true }), true);
  assert.equal(canBorrowWhole({ mine: true, lendable: true }), false);
  assert.equal(canBorrowWhole({ mine: false, lendable: false }), false);
});

test("copy: the code line, no em dashes anywhere", () => {
  assert.equal(LABELS_COPY.code("K7M2QX"), "Code: K7M2QX");
  assert.equal(LABELS_COPY.foundLine(6, "Lea"), "6 inserts \u00b7 Lea's box");
  assert.equal(LABELS_COPY.foundLine(1, "Lea"), "1 insert \u00b7 Lea's box");
  const all = JSON.stringify(Object.values(LABELS_COPY).map((v) => (typeof v === "function" ? (v as (...a: unknown[]) => string)(2, "x") : v)));
  assert.ok(!all.includes("\u2014"));
  assert.match(LABELS_COPY.sheetHint, /A4.*8.*2 by 4.*100%.*actual size.*None/);
});
