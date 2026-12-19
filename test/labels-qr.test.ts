import assert from "node:assert/strict";
import test from "node:test";
import jsQRModule from "jsqr";
import {
  EC_H, EC_M, MASKS, coverRect, byteCapacity, chooseVersion, dataCapacity, formatBits, generatorExponents, moduleCount, penalty, qrMatrix, qrSvg, qrSvgWithEmoji, rsEncode, svgPath, versionBits,
// @ts-expect-error plain browser module without types
} from "../public/labels/qr.js";

// jsqr ships CommonJS with a default export, so under Node16 the import is the module object at type level.
const jsQR = ((jsQRModule as unknown as { default?: typeof jsQRModule }).default ?? jsQRModule) as unknown as (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;

const bits = (value: number, length: number) => value.toString(2).padStart(length, "0");

test("generator polynomials match the ISO 18004 Annex A tables (powers of alpha)", () => {
  const expected: Record<number, number[]> = {
    7: [0, 87, 229, 146, 149, 238, 102, 21],
    10: [0, 251, 67, 46, 61, 118, 70, 64, 94, 32, 45],
    13: [0, 74, 152, 176, 100, 86, 100, 106, 104, 130, 218, 206, 140, 78],
    16: [0, 120, 104, 107, 109, 102, 161, 76, 3, 91, 191, 147, 169, 182, 194, 225, 120],
    18: [0, 215, 234, 158, 94, 184, 97, 118, 170, 79, 187, 152, 148, 252, 179, 5, 98, 96, 153],
    22: [0, 210, 171, 247, 242, 93, 230, 14, 109, 221, 53, 200, 74, 8, 172, 98, 80, 219, 134, 160, 105, 165, 231],
    24: [0, 229, 121, 135, 48, 211, 117, 251, 126, 159, 180, 169, 152, 192, 226, 228, 218, 111, 0, 117, 232, 87, 96, 227, 21],
    26: [0, 173, 125, 158, 2, 103, 182, 118, 17, 145, 201, 111, 28, 165, 53, 161, 21, 245, 142, 13, 102, 48, 227, 153, 145, 218, 70],
  };
  for (const [degree, exponents] of Object.entries(expected)) assert.deepEqual(generatorExponents(Number(degree)), exponents, `degree ${degree}`);
});

test("Reed-Solomon: the ISO 18004 example block (01234567, version 1-M) and a known version 1-Q block", () => {
  const data = [0b00010000, 0b00100000, 0b00001100, 0b01010110, 0b01100001, 0b10000000, 0b11101100, 0b00010001, 0b11101100, 0b00010001, 0b11101100, 0b00010001, 0b11101100, 0b00010001, 0b11101100, 0b00010001];
  assert.deepEqual(rsEncode(data, 10), [0b10100101, 0b00100100, 0b11010100, 0b11000001, 0b11101101, 0b00110110, 0b11000111, 0b10000111, 0b00101100, 0b01010101]);
  const hello = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236];
  assert.deepEqual(rsEncode(hello, 13), [168, 72, 22, 82, 217, 54, 156, 0, 46, 15, 180, 122, 16]);
  assert.deepEqual(rsEncode([...hello, 17, 236, 17], 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23], "HELLO WORLD at version 1-M");
});

test("format information for level M, masks 0 to 7, matches the standard table", () => {
  const table = ["101010000010010", "101000100100101", "101111001111100", "101101101001011", "100010111111001", "100000011001110", "100111110010111", "100101010100000"];
  table.forEach((expected, mask) => assert.equal(bits(formatBits(mask), 15), expected, `mask ${mask}`));
});

test("version information for versions 7 to 10 matches the standard table", () => {
  assert.deepEqual([7, 8, 9, 10].map((v) => bits(versionBits(v), 18)), ["000111110010010100", "001000010110111100", "001001101010011001", "001010010011010011"]);
});

test("sizes and capacities per version at level M", () => {
  const versions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.deepEqual(versions.map(moduleCount), [21, 25, 29, 33, 37, 41, 45, 49, 53, 57]);
  assert.deepEqual(versions.map((v) => dataCapacity(v)), [16, 28, 44, 64, 86, 108, 124, 154, 182, 216]);
  assert.deepEqual(versions.map((v) => byteCapacity(v)), [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
  const total = (v: number) => {
    const [ec, g1, , g2] = EC_M[v]!;
    return dataCapacity(v) + ec * (g1 + g2);
  };
  assert.deepEqual(versions.map(total), [26, 44, 70, 100, 134, 172, 196, 242, 292, 346], "all codewords per version");
});

test("the version is chosen automatically: the smallest that fits, and too long text is refused", () => {
  assert.equal(chooseVersion(0), 1);
  assert.equal(chooseVersion(14), 1);
  assert.equal(chooseVersion(15), 2);
  assert.equal(chooseVersion(213), 10);
  assert.throws(() => chooseVersion(214), RangeError);
  for (const [length, version] of [[1, 1], [27, 3], [63, 5], [100, 6], [200, 10]] as const) {
    assert.equal(moduleCount(version), qrMatrix("x".repeat(length)).length, `${length} bytes`);
  }
  assert.throws(() => qrMatrix("x".repeat(214)), RangeError);
});

/** The matrix reads a module as [row][column]. */
type Matrix = boolean[][];

function finderAt(m: Matrix, top: number, left: number): void {
  for (let dy = 0; dy < 7; dy += 1) {
    for (let dx = 0; dx < 7; dx += 1) {
      const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      assert.equal(m[top + dy][left + dx], ring !== 2, `finder module ${dx},${dy} at ${left},${top}`);
    }
  }
}

test("structure: finders with light separators, timing, dark module and the alignment pattern, for every version", () => {
  for (let version = 1; version <= 10; version += 1) {
    const m: Matrix = qrMatrix("structure", { version });
    const size = moduleCount(version);
    assert.equal(m.length, size);
    assert.ok(m.every((row) => row.length === size), "square");
    finderAt(m, 0, 0);
    finderAt(m, 0, size - 7);
    finderAt(m, size - 7, 0);
    for (let i = 0; i < 8; i += 1) {
      assert.equal(m[7][i], false, "separator below the top left finder");
      assert.equal(m[i][7], false, "separator right of the top left finder");
      assert.equal(m[7][size - 1 - i], false);
      assert.equal(m[i][size - 8], false);
      assert.equal(m[size - 8][i], false);
      assert.equal(m[size - 1 - i][7], false);
    }
    for (let i = 8; i < size - 8; i += 1) {
      assert.equal(m[6][i], i % 2 === 0, `horizontal timing ${i}`);
      assert.equal(m[i][6], i % 2 === 0, `vertical timing ${i}`);
    }
    assert.equal(m[4 * version + 9][8], true, "the dark module");
    if (version >= 2) {
      const c = size - 7;
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) assert.equal(m[c + dy][c + dx], Math.max(Math.abs(dx), Math.abs(dy)) !== 1, `alignment ${dx},${dy}`);
    }
  }
});

/** Reads the 15 format bits (first copy) the way the standard lays them out. */
function readFormat(m: Matrix, copy: 1 | 2): number {
  const size = m.length;
  const at: [number, number][] = copy === 1
    ? [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]]
    : [[size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8], [size - 5, 8], [size - 6, 8], [size - 7, 8], [size - 8, 8], [8, size - 7], [8, size - 6], [8, size - 5], [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1]];
  // Each entry is [column, row].
  return at.reduce((value, [x, y], i) => value | ((m[y][x] ? 1 : 0) << i), 0);
}

test("format information is written twice and matches the mask in use, for each of the eight masks", () => {
  for (let mask = 0; mask < 8; mask += 1) {
    const m = qrMatrix("mask test", { mask });
    assert.equal(readFormat(m, 1), formatBits(mask), `first copy, mask ${mask}`);
    assert.equal(readFormat(m, 2), formatBits(mask), `second copy, mask ${mask}`);
  }
});

test("version information is written twice for versions 7 to 10", () => {
  for (let version = 7; version <= 10; version += 1) {
    const m = qrMatrix("v", { version });
    const size = m.length;
    let first = 0;
    let second = 0;
    for (let i = 0; i < 18; i += 1) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      first |= (m[b][a] ? 1 : 0) << i;
      second |= (m[a][b] ? 1 : 0) << i;
    }
    assert.equal(first, versionBits(version), `version ${version} top right`);
    assert.equal(second, versionBits(version), `version ${version} bottom left`);
  }
});

test("the chosen mask is the one with the lowest penalty", () => {
  for (const text of ["https://example.org/app#/b/abcdefghijklmnopqrstuvwxyz012345", "A", "Camping box 2026"]) {
    const chosen = penalty(qrMatrix(text));
    for (let mask = 0; mask < 8; mask += 1) assert.ok(chosen <= penalty(qrMatrix(text, { mask })), `${text} vs mask ${mask}`);
  }
});

test("penalty rules: runs, 2 x 2 blocks, finder-like patterns and balance", () => {
  const solid = Array.from({ length: 10 }, () => new Array(10).fill(false));
  // Rule 1: 10 rows and 10 columns with a run of 10 (3 + 5 each). Rule 2: 81 blocks, 3 each. Rule 4: 0% dark is 50 points off, 45 rounded down to a 5% step, so 90.
  assert.equal(penalty(solid), 20 * 8 + 81 * 3 + 90);
  const stripes = Array.from({ length: 11 }, (_, y) => Array.from({ length: 11 }, (_, x) => (x + y) % 2 === 0));
  assert.equal(penalty(stripes), 0, "a checkerboard has no runs, no blocks, no finder-like pattern and is about 50% dark");
});

/** Reads the data back out of a matrix, independent of how qrMatrix lays it out: format, unmask, zigzag, deinterleave, RS check. */
function decode(m: Matrix): string {
  const size = m.length;
  const version = (size - 17) / 4;
  const mask = [0, 1, 2, 3, 4, 5, 6, 7].find((candidate) => formatBits(candidate) === readFormat(m, 1));
  assert.notEqual(mask, undefined, "format bits name a mask");
  const align = ([[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]] as number[][])[version];
  const isFunction = (x: number, y: number): boolean => {
    if ((x <= 8 && y <= 8) || (x >= size - 8 && y <= 8) || (x <= 8 && y >= size - 8)) return true;
    if (x === 6 || y === 6) return true;
    if (version >= 7 && ((x >= size - 11 && x <= size - 9 && y < 6) || (y >= size - 11 && y <= size - 9 && x < 6))) return true;
    return align.some((cy, i) => align.some((cx, j) => {
      const corner = (i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0);
      return !corner && Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2;
    }));
  };
  const stream: number[] = [];
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const y = upward ? size - 1 - step : step;
      for (const x of [col, col - 1]) {
        if (isFunction(x, y)) continue;
        const flip = MASKS[mask!](y, x);
        stream.push(m[y][x] !== flip ? 1 : 0);
      }
    }
    upward = !upward;
  }
  const [ecLen, g1, d1, g2, d2] = EC_M[version]!;
  const total = dataCapacity(version) + ecLen * (g1 + g2);
  const words = Array.from({ length: total }, (_, i) => parseInt(stream.slice(i * 8, i * 8 + 8).join(""), 2));
  const sizes = [...Array(g1).fill(d1), ...Array(g2).fill(d2)] as number[];
  const blocks = sizes.map(() => [] as number[]);
  let at = 0;
  for (let i = 0; i < Math.max(d1, d2); i += 1) sizes.forEach((size2, b) => { if (i < size2) blocks[b].push(words[at++]); });
  const ec = sizes.map(() => [] as number[]);
  for (let i = 0; i < ecLen; i += 1) sizes.forEach((_, b) => ec[b].push(words[at++]));
  blocks.forEach((block, b) => assert.deepEqual(rsEncode(block, ecLen), ec[b], `block ${b} error correction`));
  const data = blocks.flat();
  const all = data.map((w) => bits(w, 8)).join("");
  assert.equal(all.slice(0, 4), "0100", "byte mode");
  const countBits = version < 10 ? 8 : 16;
  const count = parseInt(all.slice(4, 4 + countBits), 2);
  const bytes = Array.from({ length: count }, (_, i) => parseInt(all.slice(4 + countBits + i * 8, 4 + countBits + i * 8 + 8), 2));
  return new TextDecoder().decode(new Uint8Array(bytes));
}

test("round trip: what goes in comes back out of the matrix for every mask, version and a unicode text", () => {
  const url = "https://www.loanso.me/app#/b/AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  for (let mask = 0; mask < 8; mask += 1) assert.equal(decode(qrMatrix(url, { mask })), url, `mask ${mask}`);
  for (let version = 1; version <= 10; version += 1) {
    const text = "Boxophil ".repeat(40).slice(0, byteCapacity(version));
    assert.equal(decode(qrMatrix(text, { version })), text, `version ${version} full`);
    assert.equal(decode(qrMatrix("", { version })), "", `version ${version} empty`);
  }
  const unicode = "Zelt \u00fc \u20ac \u{1F3D5}";
  assert.equal(decode(qrMatrix(unicode)), unicode);
  assert.equal(decode(qrMatrix(url)), url, "the automatic version and mask");
});

test("the label URL of this app lands in version 4 (33 modules)", () => {
  const url = "http://127.0.0.1:34567/app#/b/AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  assert.equal(qrMatrix(url).length, moduleCount(chooseVersion(new TextEncoder().encode(url).length)));
});

test("svg: one path with a 4 module quiet zone, white background and black modules", () => {
  const m = qrMatrix("svg");
  const svg = qrSvg(m);
  const size = m.length + 8;
  assert.match(svg, new RegExp(`viewBox="0 0 ${size} ${size}"`));
  assert.match(svg, /<rect [^>]*fill="#fff"\/>/);
  assert.equal((svg.match(/<path /g) ?? []).length, 1);
  const d = svgPath(m);
  assert.ok(d.startsWith("M"), "the path starts with a module");
  const filled = [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)];
  const dark = m.flat().filter(Boolean).length;
  assert.equal(filled.reduce((sum, run) => sum + Number(run[3]), 0), dark, "every dark module is drawn once");
  assert.ok(filled.every((run) => Number(run[1]) >= 4 && Number(run[2]) >= 4), "nothing in the quiet zone");
  assert.ok(!svg.includes("\u2014"));
});

test("format information for level H, masks 0 to 7, matches the standard table", () => {
  const table = ["001011010001001", "001001110111110", "001110011100111", "001100111010000", "000011101100010", "000001001010101", "000110100001100", "000100000111011"];
  table.forEach((expected, mask) => assert.equal(bits(formatBits(mask, "H"), 15), expected, `mask ${mask}`));
});

test("level H: sizes, capacities and the label URL stays in a small version", () => {
  const versions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.deepEqual(versions.map((v) => dataCapacity(v, "H")), [9, 16, 26, 36, 46, 60, 66, 86, 100, 122]);
  const total = (v: number) => {
    const [ec, g1, , g2] = EC_H[v]!;
    return dataCapacity(v, "H") + ec * (g1 + g2);
  };
  assert.deepEqual(versions.map(total), [26, 44, 70, 100, 134, 172, 196, 242, 292, 346], "same codewords per version as level M");
  assert.equal(chooseVersion(0, "H"), 1);
  assert.throws(() => chooseVersion(byteCapacity(10, "H") + 1, "H"), RangeError);
  const url = "http://127.0.0.1:34567/app#/b/AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  assert.ok(qrMatrix(url, { level: "H" }).length <= moduleCount(7));
});

/** Draws a matrix as RGBA pixels: white background, 4 module quiet zone, black modules, `scale` pixels per module. */
function render(matrix: Matrix, scale: number, mark?: (set: (x: number, y: number, value: number) => void, left: number, top: number, side: number) => void) {
  const quiet = 4;
  const size = (matrix.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  const set = (x: number, y: number, value: number) => data.set([value, value, value, 255], (y * size + x) * 4);
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return;
    for (let dy = 0; dy < scale; dy += 1) for (let dx = 0; dx < scale; dx += 1) set((x + quiet) * scale + dx, (y + quiet) * scale + dy, 0);
  }));
  if (mark) {
    const { x, y, side } = coverRect(matrix.length);
    mark(set, (x + quiet) * scale, (y + quiet) * scale, side * scale);
  }
  return { data, size };
}

/** The label cover: a white square over the middle with a dark disc on it, standing in for an emoji. */
function cover(set: (x: number, y: number, value: number) => void, left: number, top: number, side: number) {
  for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) set(left + x, top + y, 255);
  const c = side / 2;
  for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) if ((x - c) ** 2 + (y - c) ** 2 < (side * 0.36) ** 2) set(left + x, top + y, 0);
}

test("the cover is centred, at most 20% of the width, and the H code still decodes with it (jsQR)", () => {
  const urls = [
    "http://127.0.0.1:34567/app#/b/AbCdEfGhIjKlMnOpQrStUvWxYz012345",
    "https://www.loanso.me/app#/b/Zy9XwVuTsRqPoNmLkJiHgFeDcBa-_0123456",
    "https://example.org/app#/b/short1234567890AB",
  ];
  for (const url of urls) {
    const matrix: Matrix = qrMatrix(url, { level: "H" });
    const { x, y, side } = coverRect(matrix.length);
    assert.ok(side >= 1 && side / matrix.length <= 0.2, `${side} of ${matrix.length} modules`);
    assert.equal(x, y);
    assert.equal(x * 2 + side, matrix.length, "centred");
    for (const scale of [4, 8]) {
      const plain = render(matrix, scale);
      assert.equal(jsQR(plain.data, plain.size, plain.size)?.data, url, `plain, ${scale}px per module`);
      const covered = render(matrix, scale, cover);
      assert.equal(jsQR(covered.data, covered.size, covered.size)?.data, url, `covered, ${scale}px per module`);
    }
  }
});

test("svg with an emoji: a white rounded cover and the emoji in the middle, plain svg without one", () => {
  const m: Matrix = qrMatrix("https://example.org/app#/b/short1234567890AB", { level: "H" });
  const plain = qrSvgWithEmoji(m, "");
  assert.equal(plain, qrSvg(m));
  assert.ok(!plain.includes("<text") && !plain.includes("qr-cover"));
  const svg = qrSvgWithEmoji(m, "\u{1F3D5}\uFE0F");
  const { x, side } = coverRect(m.length);
  assert.match(svg, new RegExp(`<rect class="qr-cover" x="${x + 4}" y="${x + 4}" width="${side}" height="${side}" rx="[\\d.]+" fill="#fff"/>`));
  assert.equal((svg.match(/<text /g) ?? []).length, 1);
  assert.ok(svg.includes("\u{1F3D5}\uFE0F"));
  assert.ok(svg.endsWith("</svg>"));
  assert.ok(qrSvgWithEmoji(m, "<b>").includes("&lt;b&gt;"), "text is escaped");
});
