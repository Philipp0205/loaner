import { h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";

/** The small "Example" tag. Shown on the crate (Shelf and Cellar) and next to the title on the open box. */
export function exampleTag(box) {
  return box.example ? h("span", { class: "example-tag", "data-example-tag": "" }, COPY.exampleTag) : null;
}

/** The short hint under the title, for the owner of an example box only. */
export function exampleHint(box) {
  return box.example && box.mine ? h("p", { class: "muted small example-hint", "data-example-hint": "" }, COPY.exampleHint) : null;
}
