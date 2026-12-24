// Taking a thing in hand and putting it back: a FLIP flight of a cloned insert photo between its slot in the open box
// and the photo of the thing-in-hand sheet. Tap only. Transform only. The clone lives in <body>, and is always
// removed when the flight ends, is replaced, the screen changes, or after a give up timer. Nothing is saved.

import { SPRING } from "./lid-pose.js";
import { reducedMotion, tick } from "./motion.js";

export const LIFT_MS = 420;
export const DROP_MS = 300;
const GIVE_UP_MS = 1500;

// The flight in progress: { clone, slot, held, timer }. `held` flights (the lift) leave the slot outlined on landing.
let flight = null;

/** Gives the slot its photo back. */
const unlift = (slot) => slot?.classList.remove("lifted");

/** Removes the clone and forgets the flight. The slot is shown again unless `keepLifted`. Safe to call any time. */
export function endHandFlight(keepLifted = false) {
  if (!flight) return;
  const done = flight;
  flight = null;
  clearTimeout(done.timer);
  done.clone.remove();
  if (!keepLifted) unlift(done.slot);
}
window.addEventListener("hashchange", () => endHandFlight());

/** A fixed, inert copy of the insert photo at `rect`. It has no data-slot-photo, so nothing else matches it. */
function makeClone(source, rect, look) {
  const clone = source.cloneNode(true);
  clone.removeAttribute("data-slot-photo");
  // data-slot-placeholder stays: it gives the placeholder tile its grid centring.
  clone.removeAttribute("role");
  clone.removeAttribute("tabindex");
  clone.removeAttribute("aria-label");
  clone.setAttribute("data-hand-clone", "");
  // The placeholder tile colour comes from --td-mid on .topdown, which <body> does not have: copy the painted look.
  Object.assign(clone.style, { background: look.background, borderRadius: look.borderRadius, color: look.color });
  clone.setAttribute("aria-hidden", "true");
  Object.assign(clone.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  return clone;
}

/** The transform that takes a box at `from` onto `to`. */
function move(from, to) {
  return `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`;
}

/** Starts a flight of a copy of `source` from `from` to `to` and ends it when it lands. */
function run(source, slot, from, to, { ms, easing, held, look }) {
  endHandFlight();
  const clone = makeClone(source, from, look);
  document.body.append(clone);
  const end = () => endHandFlight(held);
  const current = { clone, slot, timer: setTimeout(end, ms + GIVE_UP_MS) };
  flight = current;
  const finish = () => { if (flight === current) end(); };
  clone.animate([{ transform: "none" }, { transform: move(from, to) }], { duration: ms, easing, fill: "forwards" }).finished.then(finish, finish);
}

/** True when a flight can run: motion is welcome and the node has a size. */
const canFly = (node, rect) => !reducedMotion() && typeof node.animate === "function" && rect.width > 0 && rect.height > 0;

/** Where a node sits at rest: its box now, minus the translateY of a sheet that is still sliding in. */
function restRect(node, sheet) {
  const rect = node.getBoundingClientRect();
  const shift = new DOMMatrix(getComputedStyle(sheet).transform).m42 || 0;
  return new DOMRect(rect.left, rect.top - shift, rect.width, rect.height);
}

/**
 * The sheet has just been shown. It rises with the spring and a copy of the slot photo lifts out of its slot into
 * the sheet photo. The slot shows a faint outline until the thing is put back. Returns the hand for putBack().
 */
export function liftOut(source, sheet, photo) {
  const slot = source.closest(".slot");
  const from = source.getBoundingClientRect();
  const to = restRect(photo, sheet);
  // Read before the slot is outlined: an outlined slot has a transparent background.
  const cs = getComputedStyle(source);
  const hand = { source, slot, photo, flown: false, look: { background: cs.backgroundColor, borderRadius: cs.borderRadius, color: cs.color } };
  if (!canFly(sheet, from) || !to.width) return hand;
  hand.flown = true;
  hand.rise = sheet.animate([{ transform: "translateY(100%)" }, { transform: "translateY(0)" }], { duration: LIFT_MS, easing: SPRING });
  run(source, slot, from, to, { ms: LIFT_MS, easing: SPRING, held: true, look: hand.look });
  slot?.classList.add("lifted");
  return hand;
}

/** The sheet is closing and the person stays on the box: the copy shrinks back into the slot. */
export function putBack(hand) {
  tick(8);
  const from = hand.photo.getBoundingClientRect();
  const to = hand.source.getBoundingClientRect();
  hand.rise?.cancel();
  if (!hand.flown || !hand.source.isConnected || !canFly(hand.source, to) || !from.width) return release(hand);
  run(hand.source, hand.slot, from, to, { look: hand.look, ms: DROP_MS, easing: "cubic-bezier(.4, 0, .2, 1)" });
  hand.slot?.classList.add("lifted");
}

/** The person leaves (item page, messages): no flight, and the slot is whole again. */
export function release(hand) {
  hand.rise?.cancel();
  endHandFlight();
  unlift(hand.slot);
}
