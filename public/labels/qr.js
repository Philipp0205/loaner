// A small QR code generator (ISO/IEC 18004): byte mode, error correction level M or H, versions 1 to 10.
// No dependency. qrMatrix() returns a boolean matrix (true is a dark module); qrSvg() draws it.
// Level H survives about 30% damage, which is what lets a label put an emoji over the middle of the code.

/** Per version at level M: [EC codewords per block, group 1 blocks, group 1 data codewords, group 2 blocks, group 2 data codewords]. */
export const EC_M = [
  null,
  [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
];

/** The same table at level H. */
export const EC_H = [
  null,
  [17, 1, 9, 0, 0], [28, 1, 16, 0, 0], [22, 2, 13, 0, 0], [16, 4, 9, 0, 0], [22, 2, 11, 2, 12],
  [28, 4, 15, 0, 0], [26, 4, 13, 1, 14], [26, 4, 14, 2, 15], [24, 4, 12, 4, 13], [28, 6, 15, 2, 16],
];

const EC_TABLES = { M: EC_M, H: EC_H };
/** The two format bits of each level. */
const LEVEL_BITS = { M: 0b00, H: 0b10 };

function table(level) {
  const found = EC_TABLES[level];
  if (!found) throw new RangeError(`Unknown error correction level ${level}.`);
  return found;
}

/** Alignment pattern center coordinates per version (versions 2 to 10 have them; version 1 has none). */
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

export const MIN_VERSION = 1;
export const MAX_VERSION = 10;

/** Modules per side: 17 + 4 * version. */
export function moduleCount(version) {
  return 17 + 4 * version;
}

/** Data codewords (before error correction) a version holds at a level (M unless told otherwise). */
export function dataCapacity(version, level = "M") {
  const [, g1, d1, g2, d2] = table(level)[version];
  return g1 * d1 + g2 * d2;
}

/** Bytes of text a version holds in byte mode: the mode (4 bits) and the count (8 bits, 16 from version 10) come off the top. */
export function byteCapacity(version, level = "M") {
  return dataCapacity(version, level) - (version < 10 ? 2 : 3);
}

/** The smallest version that holds this many bytes, else an error. This is the automatic version choice. */
export function chooseVersion(byteLength, level = "M") {
  for (let v = MIN_VERSION; v <= MAX_VERSION; v += 1) if (byteLength <= byteCapacity(v, level)) return v;
  throw new RangeError(`That text is too long for a QR code here (${byteCapacity(MAX_VERSION, level)} bytes at most).`);
}

// ---- GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D) ----

const EXP = new Array(512);
const LOG = new Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
})();

/** Multiplication in GF(256). */
export function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

/** The Reed-Solomon generator polynomial of the given degree as coefficients, highest power first (the first is 1). */
export function generatorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    poly.forEach((coef, j) => {
      next[j] ^= coef;
      next[j + 1] ^= gfMul(coef, EXP[i]);
    });
    poly = next;
  }
  return poly;
}

/** The same polynomial as powers of alpha, which is how ISO 18004 Annex A lists it (0 for the leading 1). */
export function generatorExponents(degree) {
  return generatorPoly(degree).map((coef) => LOG[coef]);
}

/** The error correction codewords for one block of data codewords: the remainder of data * x^n divided by the generator. */
export function rsEncode(data, degree) {
  const gen = generatorPoly(degree);
  const rest = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    for (let i = 0; i < degree; i += 1) rest[i] ^= gfMul(gen[i + 1], factor);
  }
  return rest;
}

// ---- Codewords ----

/** The data codewords for these bytes: mode 0100, count, bytes, terminator, then pad bytes 0xEC and 0x11. */
export function dataCodewords(bytes, version, level = "M") {
  const bits = [];
  const put = (value, count) => {
    for (let i = count - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  const total = dataCapacity(version, level) * 8;
  put(0, Math.min(4, total - bits.length));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; out.length < dataCapacity(version, level); pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

/** Splits the data into blocks, adds each block's error correction, then interleaves data and then EC codewords. */
export function interleave(data, version, level = "M") {
  const [ecLen, g1, d1, g2, d2] = table(level)[version];
  const blocks = [];
  let at = 0;
  for (let i = 0; i < g1 + g2; i += 1) {
    const size = i < g1 ? d1 : d2;
    blocks.push(data.slice(at, at + size));
    at += size;
  }
  const ec = blocks.map((block) => rsEncode(block, ecLen));
  const out = [];
  const longest = Math.max(d1, d2);
  for (let i = 0; i < longest; i += 1) for (const block of blocks) if (i < block.length) out.push(block[i]);
  for (let i = 0; i < ecLen; i += 1) for (const block of ec) out.push(block[i]);
  return out;
}

// ---- Format and version information ----

/** The 15 format bits for a level (M unless told otherwise) and a mask: 5 data bits, 10 BCH bits (generator 0x537), XOR 0x5412. */
export function formatBits(mask, level = "M") {
  const data = (LEVEL_BITS[level] << 3) | mask; // the 2 level bits, then the 3 mask bits
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** The 18 version bits for versions 7 and up: 6 data bits and 12 BCH bits (generator 0x1F25). */
export function versionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

// ---- The grid ----

const bit = (value, i) => ((value >>> i) & 1) !== 0;

/** A grid with the function patterns drawn: finders, timing, alignment, dark module and reserved format and version areas. */
function newGrid(version, level) {
  const size = moduleCount(version);
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => {
    modules[y][x] = dark;
    isFunction[y][x] = true;
  };
  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, dist !== 2 && dist !== 4);
      }
    }
  }
  const centers = ALIGN[version];
  const last = centers.length - 1;
  centers.forEach((cy, i) => centers.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const grid = { size, modules, isFunction, set };
  drawFormat(grid, 0, level);
  if (version >= 7) drawVersion(grid, version);
  return grid;
}

/** Writes the format bits for a mask into both copies and the always-dark module. */
function drawFormat({ size, set }, mask, level) {
  const bits = formatBits(mask, level);
  for (let i = 0; i <= 5; i += 1) set(8, i, bit(bits, i));
  set(8, 7, bit(bits, 6));
  set(8, 8, bit(bits, 7));
  set(7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(bits, i));
  set(8, size - 8, true);
}

/** Writes the version bits into both 3 x 6 blocks (versions 7 and up). */
function drawVersion({ size, set }, version) {
  const bits = versionBits(version);
  for (let i = 0; i < 18; i += 1) {
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    set(a, b, bit(bits, i));
    set(b, a, bit(bits, i));
  }
}

/** Puts the codeword bits into the free modules in the two-column zigzag, right to left, skipping the timing column. */
function placeData({ size, modules, isFunction }, codewords) {
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (!isFunction[y][x] && i < codewords.length * 8) {
          modules[y][x] = bit(codewords[i >>> 3], 7 - (i & 7));
          i += 1;
        }
      }
    }
  }
}

/** The eight mask conditions of the standard, by (row, column). True flips the module. */
export const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => ((((r + c) % 2) + ((r * c) % 3)) % 2) === 0,
];

/** Flips the data modules a mask selects. Applying it twice undoes it. */
function applyMask({ size, modules, isFunction }, mask) {
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!isFunction[y][x] && MASKS[mask](y, x)) modules[y][x] = !modules[y][x];
}

// ---- Penalty (the four rules of the standard) ----

/** Rule 1: runs of five or more same-colour modules in a row or column, 3 + (length - 5) each. */
function runPenalty(lines) {
  let total = 0;
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= line.length; i += 1) {
      if (i < line.length && line[i] === line[i - 1]) run += 1;
      else {
        if (run >= 5) total += 3 + (run - 5);
        run = 1;
      }
    }
  }
  return total;
}

/** Rule 3: the finder-like pattern 1011101 with four light modules on either side, 40 each. */
function finderLikePenalty(lines) {
  const a = [true, false, true, true, true, false, true, false, false, false, false];
  const b = [false, false, false, false, true, false, true, true, true, false, true];
  let total = 0;
  for (const line of lines) {
    for (let i = 0; i + 11 <= line.length; i += 1) {
      const slice = line.slice(i, i + 11);
      if (slice.every((v, k) => v === a[k]) || slice.every((v, k) => v === b[k])) total += 40;
    }
  }
  return total;
}

/** The four penalty rules summed. The mask with the lowest score wins. */
export function penalty(modules) {
  const size = modules.length;
  const columns = modules[0].map((_, x) => modules.map((row) => row[x]));
  let total = runPenalty(modules) + runPenalty(columns) + finderLikePenalty(modules) + finderLikePenalty(columns);
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const v = modules[y][x];
      if (v === modules[y][x + 1] && v === modules[y + 1][x] && v === modules[y + 1][x + 1]) total += 3;
    }
  }
  const dark = modules.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
  const percent = (dark * 100) / (size * size);
  const below = Math.floor(percent / 5) * 5;
  total += (Math.min(Math.abs(below - 50), Math.abs(below + 5 - 50)) / 5) * 10;
  return total;
}

// ---- Public API ----

/**
 * The QR code for a text as a boolean matrix (true is dark), without the quiet zone. The version is the smallest
 * that fits; the mask is the one with the lowest penalty unless `options.mask` (0 to 7) forces one, which tests use.
 * `options.level` is "M" (the default) or "H".
 */
export function qrMatrix(text, options = {}) {
  const bytes = Array.from(new TextEncoder().encode(String(text)));
  const level = options.level ?? "M";
  const version = options.version ?? chooseVersion(bytes.length, level);
  if (bytes.length > byteCapacity(version, level)) throw new RangeError("That text does not fit this QR version.");
  const grid = newGrid(version, level);
  placeData(grid, interleave(dataCodewords(bytes, version, level), version, level));
  let best = null;
  const masks = options.mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [options.mask];
  for (const mask of masks) {
    applyMask(grid, mask);
    drawFormat(grid, mask, level);
    const score = penalty(grid.modules);
    if (!best || score < best.score) best = { score, mask };
    applyMask(grid, mask);
  }
  applyMask(grid, best.mask);
  drawFormat(grid, best.mask, level);
  return grid.modules.map((row) => row.slice());
}

/** The matrix as one SVG path (one rectangle per horizontal run of dark modules), shifted by the quiet zone (4 modules). */
export function svgPath(matrix, quiet = 4) {
  let d = "";
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (!row[x]) continue;
      let end = x;
      while (end + 1 < row.length && row[end + 1]) end += 1;
      d += `M${x + quiet} ${y + quiet}h${end - x + 1}v1h-${end - x + 1}z`;
      x = end;
    }
  });
  return d;
}

/** A complete SVG string for a matrix: white square with the 4 module quiet zone, black modules. Numbers only, so it is safe as HTML. */
export function qrSvg(matrix, quiet = 4) {
  const size = matrix.length + quiet * 2;
  return `<svg class="qr-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="#fff"/><path d="${svgPath(matrix, quiet)}" fill="#000"/></svg>`;
}

/** Share of the code's width a centre cover may take. At level H a square this size is far inside what error correction repairs. */
export const COVER_SHARE = 0.2;

/**
 * The centre cover for a matrix, in modules without the quiet zone: the largest odd side that is at most 20% of the
 * width (odd, so it sits exactly in the middle of an odd-sized code), and the position of its top left corner.
 */
export function coverRect(size) {
  let side = Math.floor(size * COVER_SHARE);
  if (side % 2 === 0) side -= 1;
  side = Math.max(side, 1);
  return { x: (size - side) / 2, y: (size - side) / 2, side };
}

/** Escapes text for an SVG text node. */
function escapeText(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

/** The SVG for the centre mark: a white rounded square over the middle modules with the emoji on it. */
function coverSvg(matrix, quiet, emoji) {
  const { x, y, side } = coverRect(matrix.length);
  const left = x + quiet;
  const top = y + quiet;
  const font = (side * 0.72).toFixed(2);
  return `<rect class="qr-cover" x="${left}" y="${top}" width="${side}" height="${side}" rx="${(side * 0.22).toFixed(2)}" fill="#fff"/>`
    + `<text class="qr-emoji" x="${left + side / 2}" y="${top + side / 2}" font-size="${font}" text-anchor="middle" dominant-baseline="central" font-family="'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif">${escapeText(emoji)}</text>`;
}

/** Like qrSvg, with an emoji on a white rounded cover in the middle when `emoji` is not empty. */
export function qrSvgWithEmoji(matrix, emoji, quiet = 4) {
  const svg = qrSvg(matrix, quiet);
  if (!emoji) return svg;
  return svg.replace("</svg>", `${coverSvg(matrix, quiet, emoji)}</svg>`);
}

/**
 * The QR code for a text as a ready SVG string, at error correction level H. With an emoji, a small white square in the
 * middle holds it; without one the code is drawn plain.
 */
export function qrSvgFor(text, emoji = null) {
  return qrSvgWithEmoji(qrMatrix(text, { level: "H" }), emoji);
}
