import { go } from "../state.js";

// True once the person has moved between screens in this page load. Before that, the entry behind us may be
// another site or a blank tab, so history.back() could leave the app.
let moved = false;
window.addEventListener("hashchange", () => { moved = true; });

/** Back one screen if we got here from one of ours, else to the parent route. */
export function goBack(parent) {
  if (moved && window.history.length > 1) window.history.back();
  else go(parent);
}
