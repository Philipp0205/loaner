// Shared by every redesign animation: the reduced motion preference and the Android haptic tick.

/** True when the person asked for less motion. Read live each time, so a change takes effect at once. */
export function reducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True on Android Chrome: vibrate exists (desktop Chrome has it too, so the user agent decides). iOS has none. */
export const canVibrate = () => typeof navigator.vibrate === "function" && /android/i.test(navigator.userAgent || "");

/** One short haptic tick (8 to 10 ms) on Android. Nothing on iOS or desktop, and nothing under reduced motion. */
export function tick(ms = 8) {
  if (reducedMotion() || !canVibrate()) return;
  try {
    navigator.vibrate(ms);
  } catch {
    // A browser that refuses to vibrate is fine.
  }
}
