// The lid nodes of the box page: the tappable lid over the crate front, and the set aside lid behind the top view.
// Both are built from the box color, so they match the crate and each other.

import { h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { ASIDE } from "./lid-pose.js";
import { palette } from "./pure.js";
import { lidBand } from "./sizes.js";
import { isDark } from "./tile.js";

/** The box colors as custom properties, which the lid CSS paints with. */
const paint = (box) => {
  const p = palette(box.color, isDark());
  return `--lid-hi:${p.hi};--lid-lo:${p.top};--lid-edge:${p.edge}`;
};

/**
 * The closed lid: a button over the rim of the crate front. At rest it is see-through; when it flies, its front
 * edge, top face and shadow show. The band keeps the label slot free (see sizes.js).
 */
export function lidButton(box) {
  const band = lidBand(box.size);
  const u = (n) => `calc(${n} * 1cqw / 3)`;
  const place = band ? `;--lid-left:${u(band.left)};--lid-top:${u(band.top)};--lid-width:${u(band.width)};--lid-height:${u(band.height)}` : "";
  return h("button", { class: "lid", type: "button", "data-lid": "", "aria-label": COPY.lidOpen, style: paint(box) + place },
    h("span", { class: "lid-shade" }),
    h("span", { class: "lid-slab" }),
    h("span", { class: "lid-top lid-face" }));
}

/** The set aside lid: a real button, so it takes focus and Enter or Space. Tapping it closes the box. */
export function asideLid(box, onTap) {
  let tapped = false;
  const tap = () => { if (!tapped) { tapped = true; onTap(); } };
  const style = `${paint(box)};--aside-w:${ASIDE.width * 100}%;--aside-right:${ASIDE.right * 100}%;--aside-top:${ASIDE.top}px;--aside-ratio:${ASIDE.ratio};--aside-tilt:${ASIDE.tilt}deg`;
  return h("button", { class: "lid-aside lid-face", type: "button", "data-lid-aside": "", "aria-label": COPY.lidAside, style, onclick: tap },
    h("span", { class: "lid-shade" }));
}
