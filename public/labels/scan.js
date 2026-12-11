import { api } from "../api.js";
import { crateFront } from "../boxes/tile.js";
import { icon } from "../icons.js";
import { showSheet } from "../overlay.js";
import { go } from "../state.js";
import { h, largeTitleHead } from "../util.js";
import { LABELS_COPY as COPY } from "./copy.js";
import { canBorrowWhole, cameraProblem, isCodeShape, normalizeCode, readsQr, tokenFromScan } from "./pure.js";
import { closeThenGo } from "./sheet.js";

const SCAN_EVERY_MS = 250;
let stream = null;
let timer = null;
let generation = 0;

/** Stops the camera and the detection timer. Safe to call any time; app.js calls it whenever the route changes. */
export function stopScan() {
  generation += 1;
  if (timer) clearInterval(timer);
  timer = null;
  if (stream) for (const track of stream.getTracks()) track.stop();
  stream = null;
}

/** The round scan button for a header (Browse, Cellar). It opens #/scan. */
export function scanButton() {
  return h("button", { type: "button", class: "icon-btn", "data-scan-button": "", "aria-label": COPY.scanLabel, onclick: () => go("#/scan") }, icon("scan"));
}

/** The bottom sheet for a found box: crate front, name, count and owner, and the buttons that fit who is looking. */
function foundSheet(box, onClose) {
  let control = null;
  const open = h("button", { class: "primary block", type: "button", "data-scan-open": "", onclick: () => closeThenGo(control, `#/box/${box.id}`) }, COPY.openBox);
  const borrow = canBorrowWhole(box)
    ? h("button", { class: "block", type: "button", "data-scan-borrow": "", onclick: () => closeThenGo(control, `#/box/${box.id}/borrow`) }, COPY.borrowWhole)
    : null;
  const line = box.mine ? COPY.foundMine(box.count) : COPY.foundLine(box.count, box.owner.name);
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }), h("p", { class: "eyebrow small", "data-scan-found": "" }, COPY.boxFound));
  const body = h("div", { class: "ak-sheet-scroll scan-found" },
    h("div", { class: "scan-found-row" }, crateFront(box), h("div", null, h("h2", { "data-scan-name": "" }, box.name), h("p", { class: "muted", "data-scan-line": "" }, line))),
    h("div", { class: "stack" }, open, borrow));
  const sheet = h("div", { class: "ak-sheet", role: "dialog", "aria-modal": "true", "data-scan-sheet": "" }, head, body);
  control = showSheet(sheet, { head, onClose });
  if (!control) onClose();
}

/** The typed-code form, always visible under the viewfinder. `lookup(code)` does the work and says why it failed. */
function codeForm(lookup) {
  const input = h("input", { id: "scan-code", type: "text", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", maxlength: "12", placeholder: COPY.codePlaceholder, "data-scan-code": "" });
  const error = h("p", { class: "error-text", role: "alert", "data-scan-error": "" });
  const form = h("form", { class: "scan-code", "data-scan-form": "" },
    h("label", { class: "field", for: "scan-code" }, h("span", null, COPY.codeLabel), input),
    h("button", { class: "primary", type: "submit", "data-scan-find": "" }, COPY.find),
    error);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    error.textContent = "";
    if (!isCodeShape(input.value)) {
      error.textContent = COPY.badCode;
      return;
    }
    lookup(normalizeCode(input.value)).then((message) => (error.textContent = message || ""));
  });
  return form;
}

/**
 * The app route for a scanned sticker, #/b/<token>. A good token opens the box page (#/box/:id). A token that is
 * revoked, unknown or not shared with this person shows one plain message with a link to Scan.
 */
export async function renderLabelLink(token) {
  try {
    const { box } = await api("GET", `/api/labels/${encodeURIComponent(token)}`);
    location.replace(`#/box/${box.id}`);
    return h("div", { class: "spinner" }, "Loading...");
  } catch (error) {
    if (error.status !== 404) throw error;
    return h("section", { class: "dead-label", "data-dead-label": "" },
      h("h1", null, COPY.deadTitle),
      h("a", { class: "button primary", href: "#/scan", "data-dead-scan": "" }, COPY.deadScan));
  }
}

/**
 * The Scan screen, #/scan. The camera runs only where BarcodeDetector can read QR codes; everywhere else (and when
 * the camera is missing or refused) the fallback text shows. The typed-code form is always there. One lookup at a
 * time: while a found box is on screen, scanning pauses.
 */
export function renderScan() {
  stopScan();
  const video = h("video", { id: "scan-video", class: "hidden", autoplay: true, playsinline: true, muted: true });
  video.muted = true;
  const fallback = h("p", { id: "scan-fallback", class: "scan-fallback hidden", "data-scan-fallback": "" });
  const status = h("p", { class: "scan-status muted", role: "status", "data-scan-status": "" }, COPY.scanHint);
  let handling = false;
  let lastBad = null;

  /** Looks a box up and shows its sheet. Returns an error message (or "") for the typed form. */
  const found = async (path) => {
    if (handling) return "";
    handling = true;
    try {
      const { box } = await api("GET", path);
      status.textContent = COPY.scanHint;
      foundSheet(box, () => (handling = false));
      return "";
    } catch (error) {
      handling = false;
      return error.status === 404 ? COPY.noMatch : error.message;
    }
  };
  const fromCamera = async (token) => {
    if (token === lastBad) return;
    const message = await found(`/api/labels/${encodeURIComponent(token)}`);
    // A dead label would be asked about again every 250 ms, so it is remembered until another code shows.
    if (message) {
      lastBad = token;
      status.textContent = COPY.deadTitle;
    }
  };

  const showFallback = (text) => {
    video.classList.add("hidden");
    fallback.textContent = text;
    fallback.classList.remove("hidden");
    status.textContent = "";
  };

  /** Reads one frame; the first value that is one of our label URLs is resolved. */
  const look = async (detector, mine) => {
    const codes = await detector.detect(video);
    if (mine !== generation || handling) return;
    for (const code of codes) {
      const token = tokenFromScan(code.rawValue, location.origin);
      if (token) return fromCamera(token);
    }
    if (codes.length) status.textContent = COPY.notOurs;
  };

  /** Opens the back camera and starts reading it every 250 ms. */
  const start = async () => {
    const mine = generation;
    const Detector = window.BarcodeDetector;
    let detector = null;
    try {
      const formats = Detector && typeof Detector.getSupportedFormats === "function" ? await Detector.getSupportedFormats() : null;
      if (Detector && readsQr(formats)) detector = new Detector({ formats: ["qr_code"] });
    } catch {
      detector = null;
    }
    if (mine !== generation) return;
    if (!detector) return showFallback(COPY.noDetector);
    const media = navigator.mediaDevices;
    if (!media || typeof media.getUserMedia !== "function") return showFallback(COPY.noCamera);
    try {
      const opened = await media.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (mine !== generation) {
        for (const track of opened.getTracks()) track.stop();
        return;
      }
      stream = opened;
      video.srcObject = opened;
      video.classList.remove("hidden");
      video.play().catch(() => {});
      let reading = false;
      timer = setInterval(() => {
        if (reading || handling) return;
        reading = true;
        look(detector, mine).catch(() => {}).finally(() => (reading = false));
      }, SCAN_EVERY_MS);
    } catch (error) {
      if (mine === generation) showFallback(cameraProblem(error) === "permission" ? COPY.noPermission : COPY.noCamera);
    }
  };

  start();
  return h("section", { class: "scan-page", "data-scan-page": "", "aria-label": COPY.scanTitle },
    largeTitleHead(COPY.scanTitle),
    h("div", { class: "viewfinder" }, video, fallback, h("span", { class: "scan-frame", "aria-hidden": "true" })),
    status,
    codeForm((code) => found(`/api/labels/code/${encodeURIComponent(code)}`)));
}
