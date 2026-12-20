import { api } from "../api.js";
import { palette } from "../boxes/pure.js";
import { showSheet } from "../overlay.js";
import { go } from "../state.js";
import { busy, h, largeTitleHead, toast } from "../util.js";
import { LABELS_COPY as COPY } from "./copy.js";
import { fitSize, lineCount, pages, ticked, toggled } from "./pure.js";
import { qrSvgFor } from "./qr.js";

const PX_PER_MM = 96 / 25.4;
const PRINT_BASE_PX = (22 * 96) / 72;
const PRINT_EMOJI_BASE_PX = (18 * 96) / 72;
const PRINT_EMOJI_LINES = 3;
const PRINT_MIN_PX = (14 * 96) / 72;
const PRINT_COLUMN_PX = (105 - 2 * 5 - 50 - 2.5) * PX_PER_MM;
const SCREEN_MIN_RATIO = 0.6;

/** Width in px of the longest space-separated word of a title, measured with a canvas at the given font. */
function longestWordPx(text, font, ctx) {
  ctx.font = font;
  return Math.max(0, ...text.split(/\s+/).map((word) => ctx.measureText(word).width));
}

/** Under a big emoji the name gets three lines on paper: shrinks the print size (to the minimum) until the name wraps to at most three. */
function fitLines(text, style, family, startPx, ctx) {
  const words = text.split(/\s+/).filter(Boolean);
  let size = startPx;
  while (size > PRINT_MIN_PX) {
    ctx.font = `${style.fontWeight} ${size}px ${family}`;
    if (lineCount(words, (line) => ctx.measureText(line).width, PRINT_COLUMN_PX) <= PRINT_EMOJI_LINES) break;
    size = Math.max(PRINT_MIN_PX, size - 0.5);
  }
  return size;
}

/**
 * Shrinks a title only when its longest word is wider than its column. Paper and screen have different column
 * widths and sizes, so each is fitted on its own: print from the known mm sizes (column 42.5 mm, 22 pt base, or 18 pt
 * under a big emoji), screen from the element's own width. Results go into CSS custom properties that the print and
 * screen rules use.
 */
function fitTitle(el, ctx) {
  const style = getComputedStyle(el);
  const family = style.fontFamily;
  const text = el.textContent;
  const base = el.closest(".has-emoji") ? PRINT_EMOJI_BASE_PX : PRINT_BASE_PX;
  const printBase = longestWordPx(text, `${style.fontWeight} ${base}px ${family}`, ctx);
  let print = fitSize(base, printBase, PRINT_COLUMN_PX, PRINT_MIN_PX);
  if (el.closest(".has-emoji")) print = fitLines(text, style, family, print, ctx);
  el.style.setProperty("--name-print-size", `${print}px`);
  const screenBase = parseFloat(style.fontSize);
  const screenWord = longestWordPx(text, `${style.fontWeight} ${screenBase}px ${family}`, ctx);
  el.style.setProperty("--name-screen-size", `${fitSize(screenBase, screenWord, el.clientWidth, screenBase * SCREEN_MIN_RATIO)}px`);
}

/** Fits every sticker title in the sheet. Waits for fonts so the measuring uses the real face. */
async function fitTitles(sheet) {
  await document.fonts?.ready;
  if (!sheet.isConnected) return;
  const ctx = document.createElement("canvas").getContext("2d");
  for (const el of sheet.querySelectorAll(".sticker-name")) {
    el.style.removeProperty("--name-screen-size");
    fitTitle(el, ctx);
  }
}

/**
 * Closes a sheet, then goes to a route. Closing a sheet makes the kit step history back by one (its own popstate),
 * so going first would be undone. This waits for that popstate (or a short timeout) and then navigates once.
 */
export function closeThenGo(control, hash) {
  afterClose(control, () => go(hash));
}

/** Closes a sheet, then runs fn once, after the kit's history step back (or after a short timeout). */
export function afterClose(control, fn) {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    window.removeEventListener("popstate", run);
    fn();
  };
  window.addEventListener("popstate", run);
  control?.close();
  setTimeout(run, 1000);
}

/** A node holding a label's plain QR code. The SVG is built from numbers only, so it is safe to insert as HTML. */
function qrNode(url, className = "qr") {
  const holder = h("span", { class: className, "data-qr": "" });
  holder.innerHTML = qrSvgFor(url);
  return holder;
}

/** The box emoji as a big element, or null when the box has none. Decorative, so hidden from screen readers. */
function emojiNode(box, className) {
  return box.emoji ? h("div", { class: className, "data-emoji": "", "aria-hidden": "true" }, box.emoji) : null;
}

/** One sticker: QR, the box emoji big above the name when there is one, the name, the short code small and quiet and a crate color chip. */
function sticker(box, label) {
  const chip = h("span", { class: "sticker-chip", "data-color": box.color, role: "img", "aria-label": COPY.colorChip(box.color) });
  chip.style.background = palette(box.color, false).mid;
  return h("article", { class: box.emoji ? "sticker has-emoji" : "sticker", "data-sticker": box.id },
    qrNode(label.url, "sticker-qr"),
    h("div", { class: "sticker-text" },
      emojiNode(box, "sticker-emoji"),
      h("div", { class: "sticker-name" }, box.name),
      h("div", { class: "sticker-code", "data-sticker-code": "" }, label.code),
      h("div", { class: "sticker-foot" }, chip)));
}

/**
 * The box page label sheet: the QR, the code, Print (opens the sticker sheet with just this box ticked) and
 * New label (asks first, then switches the old sticker off). The label is made on first use.
 */
export async function openLabelSheet(box) {
  const { label } = await api("GET", `/api/boxes/${box.id}/label`);
  let control = null;
  const qr = h("div", { class: "label-qr" });
  const code = h("p", { class: "label-code", "data-label-code": "" });
  const show = (next) => {
    qr.replaceChildren(qrNode(next.url));
    code.textContent = COPY.code(next.code);
    qr.dataset.token = next.token;
  };
  show(label);
  const print = h("button", { class: "primary", type: "button", "data-label-print": "", onclick: () => closeThenGo(control, `#/labels/${box.id}`) }, COPY.print);
  const fresh = h("button", { type: "button", "data-label-new": "", onclick: () => {
    if (!confirm(COPY.newLabelConfirm)) return;
    busy(fresh, async () => {
      show((await api("POST", `/api/boxes/${box.id}/label/reprint`)).label);
      toast(COPY.newLabelDone);
    });
  } }, COPY.newLabel);
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }), h("h2", { id: "label-sheet-title" }, COPY.labelTitle(box.name)));
  const body = h("div", { class: "ak-sheet-scroll label-sheet" }, emojiNode(box, "label-emoji"), qr, code, h("p", { class: "muted small" }, COPY.labelHint), h("div", { class: "row" }, print, fresh));
  const sheet = h("div", { class: "ak-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "label-sheet-title", "data-label-sheet": "" }, head, body);
  control = showSheet(sheet, { head });
}

/** Loads the label of every ticked box that has none loaded yet (the server makes one on first use). */
async function loadLabels(boxes, labels) {
  const missing = boxes.filter((box) => !labels.has(box.id));
  await Promise.all(missing.map(async (box) => labels.set(box.id, (await api("GET", `/api/boxes/${box.id}/label`)).label)));
}

/** The tick list: a checkbox per box plus Tick all and Tick none. */
function tickList(boxes, ids, change) {
  const rows = boxes.map((box) => {
    const input = h("input", { type: "checkbox", "data-label-tick": box.id, checked: ids.has(box.id), onchange: () => change(toggled(ids, box.id)) });
    return h("label", { class: "chip" }, input, box.name);
  });
  const all = h("button", { type: "button", "data-tick-all": "", onclick: () => change(new Set(boxes.map((box) => box.id))) }, COPY.tickAll);
  const none = h("button", { type: "button", "data-tick-none": "", onclick: () => change(new Set()) }, COPY.tickNone);
  return h("div", { class: "label-ticks" }, h("div", { class: "chips" }, rows), h("div", { class: "shelf-actions" }, all, none));
}

/**
 * The sticker sheet, #/labels (all boxes ticked) or #/labels/<boxId> (just that box). The screen part
 * (ticks, Print) is hidden when printing, so the paper shows only the A4 grid of stickers.
 */
export async function renderLabels(onlyId = null) {
  const { shelves } = await api("GET", "/api/cellar");
  const boxes = shelves.flatMap((shelf) => shelf.boxes || []);
  const labels = new Map();
  let ids = new Set(onlyId && boxes.some((box) => box.id === onlyId) ? [onlyId] : boxes.map((box) => box.id));
  const controls = h("div", { class: "no-print" });
  const sheet = h("div", { class: "sticker-sheet", "data-sticker-sheet": "" });
  const print = h("button", { class: "primary", type: "button", "data-print-sheet": "", onclick: () => window.print() }, COPY.printSheet);
  const status = h("p", { class: "muted", role: "status", "data-label-count": "" });
  let latest = 0;

  /** Redraws the ticks and the stickers. A slower, older draw never overwrites a newer one. */
  const draw = async (next) => {
    ids = next;
    latest += 1;
    const mine = latest;
    const chosen = ticked(boxes, ids);
    controls.replaceChildren(tickList(boxes, ids, draw));
    print.disabled = chosen.length === 0;
    status.textContent = chosen.length ? COPY.count(chosen.length) : COPY.nothingTicked;
    await loadLabels(chosen, labels);
    if (mine !== latest) return;
    sheet.replaceChildren(...pages(chosen).map((page) => h("div", { class: "sticker-grid", "data-sticker-page": "" }, page.map((box) => sticker(box, labels.get(box.id))))));
    await fitTitles(sheet);
  };

  const back = h("button", { class: "link", type: "button", onclick: () => (window.history.length > 1 ? window.history.back() : go("#/mine")) }, COPY.back);
  const head = h("div", { class: "no-print" }, back, largeTitleHead(COPY.sheetTitle), h("p", { class: "muted" }, boxes.length ? COPY.sheetHint : COPY.noBoxes));
  const page = h("div", { class: "labels-page", "data-tab": "mine" }, head, boxes.length ? [controls, h("div", { class: "no-print" }, status, print)] : null, sheet);
  if (boxes.length) await draw(ids);
  // The sheet is not in the page while the first draw runs, so fit again whenever it gets a width (attach, resize).
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => fitTitles(sheet)).observe(sheet);
  return page;
}
