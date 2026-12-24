// Where the lid rests when it is set aside, and the keyframes that carry it there and back. Pure: no DOM access,
// so the numbers can be tested. lid.js plays the keyframes, lid-ui.js builds the nodes.

export const LID_MS = 540;
/** The set aside lid, in hero units: width and right edge as shares of the hero width, top in px, tilt in degrees. */
export const ASIDE = { width: 0.42, right: 0.04, top: 12, tilt: -7, ratio: 2.5 };
const LIFT_PX = 26;

/** A spring (damping 0.7, about 4.6 percent overshoot) as a CSS easing. */
export const SPRING = "linear(0 0%, 0.043 3.6%, 0.146 7.1%, 0.280 10.7%, 0.424 14.3%, 0.562 17.9%, 0.685 21.4%, 0.790 25%, 0.874 28.6%, 0.938 32.1%, 0.984 35.7%, 1.015 39.3%, 1.034 42.9%, 1.043 46.4%, 1.046 50%, 1.044 53.6%, 1.039 57.1%, 1.033 60.7%, 1.026 64.3%, 1.020 67.9%, 1.014 71.4%, 1.010 75%, 1.006 78.6%, 1.003 82.1%, 1.001 85.7%, 0.999 89.3%, 0.998 92.9%, 0.998 96.4%, 1 100%)";

const tf = (dx, dy, rot, scale) => `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(${scale})`;

/**
 * How far the closed lid has to travel to become the set aside lid: the move between the two centers, the scale
 * that takes the lid width to the aside width, and the tilt. Both rects are from getBoundingClientRect, the lid
 * untransformed. The aside lid is placed by the same ASIDE numbers in CSS, so the two meet exactly.
 */
export function asidePose(lid, hero) {
  const width = hero.width * ASIDE.width;
  const height = width / ASIDE.ratio;
  const cx = hero.right - hero.width * ASIDE.right - width / 2;
  const cy = hero.top + ASIDE.top + height / 2;
  return {
    dx: cx - (lid.left + lid.width / 2),
    dy: cy - (lid.top + lid.height / 2),
    scale: width / lid.width,
    rot: ASIDE.tilt,
  };
}

/** The three poses between the box and the set aside spot. */
function stops(p) {
  return {
    rest: tf(0, 0, 0, 1),
    up: `translateY(-${LIFT_PX}px) scale(1.02)`,
    mid: tf(p.dx * 0.55, p.dy - 46, p.rot * 0.6, 1 - (1 - p.scale) * 0.5),
    end: tf(p.dx, p.dy, p.rot, p.scale),
  };
}

const EASE_A = "cubic-bezier(.4, 0, .3, 1)";
const EASE_B = "cubic-bezier(.4, 0, .2, 1)";

/**
 * Keyframes for lifting off. Rises (0 to 30%), tilts and slides while the front edge turns into the top face
 * (30 to 60%), then settles behind the box on a spring (60 to 100%). The shadow is its own layer: opacity only.
 */
export function liftKeys(p) {
  const s = stops(p);
  return {
    lid: [
      { transform: s.rest, easing: "cubic-bezier(.3, .6, .4, 1)" },
      { transform: s.up, offset: 0.3, easing: EASE_A },
      { transform: s.mid, offset: 0.6, easing: SPRING },
      { transform: s.end },
    ],
    shade: [{ opacity: 0 }, { opacity: 0.55, offset: 0.3 }, { opacity: 0.35, offset: 0.8 }, { opacity: 0.3 }],
    slab: [{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.32 }, { opacity: 0, offset: 0.62 }, { opacity: 0 }],
    top: [{ opacity: 0 }, { opacity: 0, offset: 0.32 }, { opacity: 1, offset: 0.62 }, { opacity: 1 }],
  };
}

/** Keyframes for putting the lid back: the same path in reverse, then a soft settle onto the box. */
export function dropKeys(p) {
  const s = stops(p);
  return {
    lid: [
      { transform: s.end, easing: EASE_A },
      { transform: s.mid, offset: 0.3, easing: EASE_B },
      { transform: s.up, offset: 0.68, easing: SPRING },
      { transform: s.rest },
    ],
    shade: [{ opacity: 0.3 }, { opacity: 0.5, offset: 0.68 }, { opacity: 0 }],
    slab: [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.66 }, { opacity: 1, offset: 0.96 }, { opacity: 0 }],
    top: [{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0, offset: 0.66 }, { opacity: 0 }],
  };
}
