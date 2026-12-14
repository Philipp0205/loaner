// The crate lid: the owner taps it, the lid swings open, then the crate front morphs into the top view.
// The logic lives here; screen.js builds the nodes and passes in the swap.

export const SWING_MS = 300;
export const VT_NAME = "box-view";

let openId = null;

/** Whether this box was opened and the page is being redrawn. Opening another box closes the first. */
export const isOpen = (id) => openId === id;
export const setOpen = (id) => { openId = id; };

/** True when the person asked for less motion. */
export function reducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs swap inside a view transition when the browser has them, else plainly. A failed transition never throws. */
export async function morph(swap, from, to) {
  if (typeof document.startViewTransition !== "function") return swap();
  const root = document.documentElement;
  from.style.viewTransitionName = VT_NAME;
  root.dataset.lid = "";
  const done = () => { delete root.dataset.lid; if (to.isConnected) to.style.viewTransitionName = ""; };
  try {
    const transition = document.startViewTransition(() => {
      from.style.viewTransitionName = "";
      swap();
      to.style.viewTransitionName = VT_NAME;
    });
    await transition.finished.catch(() => {});
  } catch {
    if (from.isConnected) swap();
  }
  done();
}

/**
 * Opens the lid. `lid` is the tappable element with the flap, `from` the crate front, `to` the top view node.
 * swap() puts the top view in the hero. With reduced motion there is no swing and no morph.
 */
export async function openLid({ lid, from, to, swap }) {
  if (reducedMotion()) return swap();
  lid.classList.add("open");
  await wait(SWING_MS);
  await morph(swap, from, to);
}
