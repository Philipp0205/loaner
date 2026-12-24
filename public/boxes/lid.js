// The crate lid: tap it and it lifts off and lands behind the box, then the front turns into the top view.
// Tap the set aside lid and it comes back along the same path. The logic lives here; lid-pose.js has the numbers,
// lid-ui.js builds the nodes and screen.js passes in the swap.

import { asidePose, dropKeys, LID_MS, liftKeys } from "./lid-pose.js";

export const HANDOFF_MS = 220;

/** The open lid is its own route, so it has its own history entry: Back closes the lid before it leaves the box. */
export const closedHash = (id) => `#/box/${id}`;
export const openHash = (id) => `#/box/${id}/open`;

/** True on the open route of a box (#/box/:id/open). */
export const onOpenRoute = () => /^#\/box\/[^/]+\/open$/.test(location.hash);

// The box whose lid is off right now. The closed page uses it to bring the lid back with a flight.
let openId = null;
window.addEventListener("hashchange", () => {
  const route = /^#\/box\/([^/]+)(\/open)?$/.exec(location.hash);
  if (!route || route[1] !== openId) openId = null;
});

/** True once, when the box page is drawn closed right after its lid was off. */
export function takeLidReturn(id) {
  const was = openId === id && !onOpenRoute();
  if (was) openId = null;
  return was;
}

/** Notes that the box page is drawn with the lid off (the open route, however it was reached). */
export const noteOpen = (id) => { openId = id; };

/**
 * Gives the open lid its history entry. The page already shows the top view, so this makes no hashchange.
 * Opening again after a close pushes over the forward entry, so entries never stack. A box opened from the borrow
 * link has no closed entry to come back to, so its entry is replaced.
 */
export function markOpen(id) {
  noteOpen(id);
  if (location.hash === closedHash(id)) history.pushState({ lidOpen: true }, "", openHash(id));
  else if (location.hash === `${closedHash(id)}/borrow`) history.replaceState(history.state, "", openHash(id));
}

/**
 * Shuts the lid. An entry we pushed is stepped back over, so closing leaves nothing behind. An open route that was
 * loaded directly (a reload keeps the pushed entry, a deep link does not) is replaced by the closed route.
 */
export function closeLid() {
  if (history.state?.lidOpen) history.back();
  else location.replace(location.hash.replace(/\/open$/, ""));
}

/** True when the person asked for less motion. */
export function reducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True when the lid can fly: Web Animations exist and motion is welcome. */
const canFly = (lid) => !reducedMotion() && typeof lid.animate === "function";

/**
 * Plays one set of keyframes on the lid and its three layers (front edge, top face, shadow) and resolves when
 * they end. The lid moves by transform and the layers by opacity only. A cancelled run resolves too.
 */
function fly(lid, keys, fill) {
  const run = (node, frames, easing) => node?.animate(frames, { duration: LID_MS, fill, easing });
  const layer = (name) => lid.querySelector(`.lid-${name}`);
  const runs = [run(lid, keys.lid), run(layer("shade"), keys.shade), run(layer("slab"), keys.slab), run(layer("top"), keys.top)];
  return Promise.all(runs.filter(Boolean).map((a) => a.finished)).catch(() => {});
}

/**
 * Lifts the lid off. `lid` is the tappable lid, `hero` the box hero, `to` the top view node. The lid flies to the
 * set aside spot and holds there; swap() then puts the top view and the real set aside lid in its place in the same
 * frame, so nothing jumps, and the top view fades in. With reduced motion there is no flight.
 */
export async function openLid({ lid, hero, to, swap }) {
  if (!canFly(lid)) return swap();
  const pose = asidePose(lid.getBoundingClientRect(), hero.getBoundingClientRect());
  await fly(lid, liftKeys(pose), "forwards");
  if (!hero.isConnected) return;
  swap();
  to.animate?.([{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "scale(1)" }], { duration: HANDOFF_MS, easing: "cubic-bezier(.2, .7, .3, 1)" });
}

/**
 * The closed page was just drawn after the lid was off. Starts the lid at the set aside spot and drops it onto the
 * box with a soft settle, while the front fades in. The flight leaves nothing behind when it ends.
 */
export function returnLid({ lid, hero, front }) {
  if (!canFly(lid) || !hero.isConnected) return;
  const pose = asidePose(lid.getBoundingClientRect(), hero.getBoundingClientRect());
  front.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  fly(lid, dropKeys(pose), "none");
}
