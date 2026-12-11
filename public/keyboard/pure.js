/** Pure math for the on-screen keyboard. No DOM here, so it can be unit tested. */
export const KB_OPEN_PX = 80;

/** Pixels between the layout viewport bottom and the visual viewport bottom, never negative. */
export function keyboardInset(innerHeight, vv) {
  return Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
}

/** The values to publish on <html>: { inset, top, height, open }. */
export function viewportVars(innerHeight, vv) {
  const inset = keyboardInset(innerHeight, vv);
  return { inset, top: Math.round(vv.offsetTop), height: Math.round(vv.height), open: inset > KB_OPEN_PX };
}

/** True when the element's box sticks out of the visible band [top, bottom]. */
export function outsideBand(rect, top, bottom) {
  return rect.top < top || rect.bottom > bottom;
}
