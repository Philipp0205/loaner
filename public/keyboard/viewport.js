import { outsideBand, viewportVars } from "./pure.js";

const SETTLE_MS = 350; // the keyboard animation, not a test wait
let timer = 0;

/** Publishes --kb-inset, --vv-top, --vv-height and the kb-open class on <html>. */
function publish() {
  const vv = window.visualViewport;
  if (!vv) return;
  const v = viewportVars(window.innerHeight, vv);
  const root = document.documentElement;
  root.style.setProperty("--kb-inset", `${v.inset}px`);
  root.style.setProperty("--vv-top", `${v.top}px`);
  root.style.setProperty("--vv-height", `${v.height}px`);
  root.classList.toggle("kb-open", v.open);
}

/** The focused field, if it lives inside a sheet. */
function sheetField() {
  const el = document.activeElement;
  return el && el.closest?.(".ak-sheet") && el !== document.body ? el : null;
}

/** Scrolls the focused sheet field into the visible band once the keyboard has settled. */
function keepFieldVisible() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const el = sheetField();
    const vv = window.visualViewport;
    if (!el || !vv) return;
    if (outsideBand(el.getBoundingClientRect(), vv.offsetTop, vv.offsetTop + vv.height)) el.scrollIntoView({ block: "nearest" });
  }, SETTLE_MS);
}

function onChange() {
  publish();
  if (sheetField()) keepFieldVisible();
}

/** Starts tracking the visual viewport. Safe to call once at boot. */
export function startKeyboardViewport() {
  publish();
  const vv = window.visualViewport;
  vv?.addEventListener("resize", onChange);
  vv?.addEventListener("scroll", onChange);
  window.addEventListener("resize", onChange);
  document.addEventListener("focusin", onChange);
  document.addEventListener("focusout", () => setTimeout(publish, 0));
}
