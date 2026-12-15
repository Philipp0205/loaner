// The crate lid: the owner taps it, the lid swings open, then the crate front morphs into the top view.
// The logic lives here; screen.js builds the nodes and passes in the swap.

export const SWING_MS = 550;
export const HANDOFF_MS = 350;
export const VT_NAME = "box-view";
/** A spring (damping 0.7, about 4.6 percent overshoot) as a CSS easing. boxes.css repeats it for the morph. */
export const SPRING = "linear(0 0%, 0.043 3.6%, 0.146 7.1%, 0.280 10.7%, 0.424 14.3%, 0.562 17.9%, 0.685 21.4%, 0.790 25%, 0.874 28.6%, 0.938 32.1%, 0.984 35.7%, 1.015 39.3%, 1.034 42.9%, 1.043 46.4%, 1.046 50%, 1.044 53.6%, 1.039 57.1%, 1.033 60.7%, 1.026 64.3%, 1.020 67.9%, 1.014 71.4%, 1.010 75%, 1.006 78.6%, 1.003 82.1%, 1.001 85.7%, 0.999 89.3%, 0.998 92.9%, 0.998 96.4%, 1 100%)";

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

/** Swings the flap with the Web Animations API. Without it the CSS transition on .open does the swing. */
function swing(lid) {
  const flap = lid.querySelector(".lid-flap");
  if (!flap || typeof flap.animate !== "function") return lid.classList.add("open");
  lid.dataset.spring = "";
  lid.classList.add("open");
  flap.animate(
    [{ transform: "rotateX(0deg)", filter: "brightness(1)" }, { transform: "rotateX(-105deg)", filter: "brightness(.7)" }],
    { duration: SWING_MS, easing: SPRING },
  );
  flap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60, easing: "ease-out" });
}

/**
 * Opens the lid. `lid` is the tappable element with the flap, `from` the crate front, `to` the top view node.
 * swap() puts the top view in the hero. The handoff starts while the lid is still swinging, so it is one motion.
 * With reduced motion there is no swing and no morph.
 */
export async function openLid({ lid, from, to, swap }) {
  if (reducedMotion()) return swap();
  swing(lid);
  await wait(HANDOFF_MS);
  await morph(swap, from, to);
}
