// Pulling a box off the shelf and putting it back: a FLIP flight of a cloned crate front between the shelf slot
// and the box page hero. Tap only. The clone lives in <body> and is always removed when the flight ends,
// is replaced, or never finds its landing spot. Reduced motion skips it all.

import { reducedMotion, tick } from "./motion.js";

export const PULL_MS = 520;
const GIVE_UP_MS = 3000;

// The flight in progress: { kind, id, clone, from, timer, restore }. "pull" lands in the hero, "put" on the slot.
let flight = null;

/** True from the tap until the clone is gone. The router uses it to skip the page slide. */
export const flying = () => flight !== null;

/** Removes the clone, gives the slot and the hero back, and forgets the flight. Safe to call any time. */
export function endFlight() {
  if (!flight) return;
  const done = flight;
  flight = null;
  clearTimeout(done.timer);
  done.clone.remove();
  done.restore?.();
}

/** A clone of the crate front as a fixed, inert picture at `rect`. */
function makeClone(crate, rect) {
  const clone = crate.cloneNode(true);
  clone.removeAttribute("data-crate");
  clone.querySelectorAll("button, input").forEach((node) => node.remove());
  clone.classList.add("flying-crate");
  clone.setAttribute("aria-hidden", "true");
  Object.assign(clone.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  return clone;
}

function begin(kind, id, crate) {
  endFlight();
  if (reducedMotion() || typeof crate.animate !== "function") return;
  const from = crate.getBoundingClientRect();
  if (!from.width || !from.height) return;
  const clone = makeClone(crate, from);
  document.body.append(clone);
  flight = { kind, id, clone, from, restore: null, timer: setTimeout(endFlight, GIVE_UP_MS) };
}

/** A shelf crate was tapped: fly a copy of it and fade its slot to an outline. */
export function startPull(tile, id) {
  const crate = tile.querySelector("[data-crate]");
  if (!crate) return;
  tick(8);
  begin("pull", id, crate);
  if (!flight) return;
  tile.classList.add("pulled");
  flight.restore = () => tile.classList.remove("pulled");
}

/** Back from a closed box page: fly a copy of the hero crate towards its shelf slot. An open lid has no crate to fly. */
export function startPut() {
  const page = document.querySelector("[data-box-page]");
  const crate = page?.querySelector(".box-hero > [data-crate]");
  if (crate) begin("put", page.dataset.boxPage, crate);
}

/** Where the clone should land on the screen that just showed, or null. */
function landingSpot(root, { kind, id }) {
  const key = CSS.escape(String(id));
  if (kind === "pull") return root.querySelector(`[data-box-page="${key}"] .box-hero > [data-crate]`);
  return root.querySelector(`button.crate-tile[data-box="${key}"] [data-crate]`);
}

/** The transform that takes the clone from where it started onto `to`. */
function frames(from, to) {
  const move = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`;
  return [{ transform: "none" }, { transform: move }];
}

/**
 * Called after each screen is shown. Lands the clone on its spot with WAAPI, hiding the real crate until it arrives
 * (the slot stays an outline). With no spot (a direct link, another screen) the clone is simply removed.
 */
export function landFlight(root) {
  const current = flight;
  if (!current) return;
  const spot = landingSpot(root, current);
  const to = spot?.getBoundingClientRect();
  if (!spot || !to.width) return endFlight();
  const tile = spot.closest(".crate-tile");
  spot.style.opacity = "0";
  tile?.classList.add("pulled");
  current.restore = () => { spot.style.opacity = ""; tile?.classList.remove("pulled"); };
  clearTimeout(current.timer);
  current.timer = setTimeout(endFlight, PULL_MS + 400);
  const run = current.clone.animate(frames(current.from, to), { duration: PULL_MS, easing: "ease-out", fill: "forwards" });
  const finish = () => { if (flight === current) endFlight(); };
  run.finished.then(finish, finish);
}
