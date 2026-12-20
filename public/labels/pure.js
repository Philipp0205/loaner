/** Logic for QR labels that needs no DOM, so it can be unit tested. */

/** Letters and digits of a label code: no 0, O, 1, I or L. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 6;
/** Stickers on one A4 page: 2 columns by 4 rows. */
export const PER_PAGE = 8;

/** A typed code as the server wants it: upper case, spaces and dashes dropped. */
export function normalizeCode(value) {
  return String(value ?? "").toUpperCase().replace(/[\s-]+/g, "");
}

/** True when the text has the shape of a label code (6 characters from the alphabet). */
export function isCodeShape(value) {
  const code = normalizeCode(value);
  return code.length === CODE_LENGTH && [...code].every((char) => CODE_ALPHABET.includes(char));
}

/**
 * The label token in a scanned value, or null. Only a URL of this app's own origin with the fragment #/b/<token>
 * counts, so a scanned QR from anywhere else is never followed.
 */
export function tokenFromScan(value, origin) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const match = /^#\/b\/([A-Za-z0-9_-]{16,64})$/.exec(url.hash);
  return match ? match[1] : null;
}

/** True when a BarcodeDetector class can read QR codes. `formats` is the list getSupportedFormats() gave, or null if unknown. */
export function readsQr(formats) {
  return formats === null || (Array.isArray(formats) && formats.includes("qr_code"));
}

/** The camera fallback kind for an error from getUserMedia: "permission" or "none". */
export function cameraProblem(error) {
  const name = error && error.name;
  return name === "NotAllowedError" || name === "SecurityError" ? "permission" : "none";
}

/** Splits boxes into A4 pages of eight stickers. */
export function pages(boxes, perPage = PER_PAGE) {
  const out = [];
  for (let i = 0; i < boxes.length; i += perPage) out.push(boxes.slice(i, i + perPage));
  return out;
}

/**
 * The title size that keeps its longest word on one line: basePx if the word fits the column, else the largest
 * size (linear scale) that fits, never below minPx. Below minPx the word may break (CSS break-word fallback).
 */
export function fitSize(basePx, longestWordPx, columnPx, minPx) {
  if (!(longestWordPx > columnPx)) return basePx;
  return Math.max(minPx, (basePx * columnPx) / longestWordPx);
}

/**
 * How many lines a title takes in a column when its words wrap greedily. `widthOf(text)` is the measured width of a
 * string. A single word wider than the column still counts as one line.
 */
export function lineCount(words, widthOf, columnPx) {
  let lines = 0;
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (!current || widthOf(next) <= columnPx) {
      current = next;
    } else {
      lines += 1;
      current = word;
    }
  }
  return current ? lines + 1 : lines;
}

/** The ids after ticking or unticking one. Order of the list is kept by the caller, so this returns a Set. */
export function toggled(ids, id) {
  const next = new Set(ids);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** The boxes whose ids are ticked, in the order of the full list. */
export function ticked(boxes, ids) {
  return boxes.filter((box) => ids.has(box.id));
}

/** True when a Borrow whole box button makes sense: someone else's box that is lendable. */
export function canBorrowWhole(box) {
  return !box.mine && !!box.lendable;
}
