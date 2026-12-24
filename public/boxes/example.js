import { h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";

/** The small "Example" tag. Shown on the crate (Shelf and Cellar). */
export function exampleTag(box) {
  return box.example ? h("span", { class: "example-tag", "data-example-tag": "" }, COPY.exampleTag) : null;
}
