export const LONG_PRESS_MS = 500;
const MOVE_PX = 10;

/** Calls `fn` after a long press on `el` (pointer held ~500 ms, not moved) and on contextmenu. A tap still clicks. */
export function onLongPress(el, fn) {
  let timer = null;
  let start = null;
  let fired = false;
  const cancel = () => { clearTimeout(timer); timer = null; };
  el.addEventListener("pointerdown", (event) => {
    fired = false;
    start = { x: event.clientX, y: event.clientY };
    cancel();
    timer = setTimeout(() => { timer = null; fired = true; fn(); }, LONG_PRESS_MS);
  });
  el.addEventListener("pointermove", (event) => {
    if (timer && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_PX) cancel();
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(type, cancel);
  el.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    cancel();
    if (!fired) fn();
  });
  // The click that ends a long press must not open the sheet a second time.
  el.addEventListener("click", (event) => {
    if (fired) { fired = false; event.stopImmediatePropagation(); }
  }, true);
}
