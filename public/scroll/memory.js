import { makeEntryId, navKind } from "./pure.js";

// Where each screen was scrolled to when the person left it, by route. Only a back or forward step reads it.
const positions = new Map();
let shownHash = null;
let lastId = null;
let counter = 0;
let stopWaiting = null;

/**
 * Turns the browser's own scroll restore off. It would move the old screen to the saved spot of the entry we go
 * back to, before the new screen exists, and then give up when that screen is drawn short. We restore it ourselves.
 */
export function manualScroll() {
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
}

/**
 * Gives the current history entry an id the first time it is seen, so a later visit can be told from a new push.
 * Returns the id the entry had before this call (null for a new entry).
 */
function stampEntry() {
  const had = history.state && typeof history.state.scrollEntry === "string" ? history.state.scrollEntry : null;
  if (!had) history.replaceState({ ...(history.state || {}), scrollEntry: makeEntryId(Date.now(), ++counter) }, "");
  return had;
}

/**
 * Call when a navigation starts, while the old screen is still up. It remembers where the old screen was scrolled,
 * stops any restore still waiting, and says what kind of navigation this is (see navKind).
 */
export function beginNav(tapped) {
  cancelRestore();
  if (shownHash) positions.set(shownHash, window.scrollY);
  const entryId = stampEntry();
  const kind = navKind({ tapped, entryId, lastId });
  lastId = history.state?.scrollEntry || null;
  return kind;
}

/** Stops holding the scroll in place. */
export function cancelRestore() {
  stopWaiting?.();
  stopWaiting = null;
}

/**
 * Scrolls to `y` and holds it there while the page settles. A page that loads its lists after it is drawn is too
 * short at first, so the browser clamps the scroll, and a list that arrives above the spot would push it down
 * (scroll anchoring). So we put it back each time the page changes size, until the person scrolls or taps, or the
 * next navigation starts. No timer: the page tells us when it has grown.
 */
function restore(y, root) {
  const hold = () => {
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
  };
  const observer = new ResizeObserver(hold);
  const events = ["wheel", "touchstart", "keydown", "pointerdown"];
  const quit = () => cancelRestore();
  document.documentElement.style.overflowAnchor = "none";
  observer.observe(root);
  events.forEach((name) => window.addEventListener(name, quit, { passive: true, once: true }));
  stopWaiting = () => {
    observer.disconnect();
    events.forEach((name) => window.removeEventListener(name, quit));
    document.documentElement.style.overflowAnchor = "";
  };
  hold();
}

/**
 * Call once the new screen is in the page. A back or forward step, and a tap on another tab, get back the scroll
 * the screen had when it was left (held until the page has settled). A tab with no saved spot keeps what the tab
 * bar restored. Anything else starts at the top.
 */
export function arrived(kind, hash, root) {
  shownHash = hash;
  const back = (kind === "traversal" || kind === "tab") && positions.has(hash);
  if (back) restore(positions.get(hash), root);
  else if (kind !== "tab") window.scrollTo(0, 0);
}
