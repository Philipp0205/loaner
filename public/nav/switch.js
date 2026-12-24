import { go } from "../state.js";
import { h } from "../util.js";
import { NAV_COPY } from "./copy.js";
import { SIDES, saveSide, sideHash } from "./shelf.js";

/** The Mine / Shared switch under the Shelf title. A tap saves the side and opens its root route. */
export function sideSwitch(current) {
  const button = (side) => h("button", {
    type: "button",
    class: `seg-btn${side === current ? " on" : ""}`,
    "data-side": side,
    "aria-pressed": side === current ? "true" : "false",
    onclick: () => {
      if (side === current) return;
      saveSide(localStorage, side);
      go(sideHash(side));
    },
  }, NAV_COPY.sides[side]);
  return h("div", { class: "seg", role: "group", "aria-label": NAV_COPY.switchLabel, "data-side-switch": "" }, SIDES.map(button));
}
