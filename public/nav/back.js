import { closeLid, onOpenRoute } from "../boxes/lid.js";
import { startPut } from "../boxes/pull.js";
import { go } from "../state.js";

// True once the person has moved between screens in this page load. Before that, the entry behind us may be
// another site or a blank tab, so history.back() could leave the app.
let moved = false;
// The lid opening or closing only changes the end of the hash, and it is not a move to another screen.
const stripOpen = (url) => url.replace(/\/open$/, "");
window.addEventListener("hashchange", (event) => {
  if (event.oldURL === event.newURL || stripOpen(event.oldURL) !== stripOpen(event.newURL)) moved = true;
});

/** Back one screen if we got here from one of ours, else to the parent route. An open lid closes first. */
export function goBack(parent) {
  if (onOpenRoute()) return closeLid();
  startPut();
  if (moved && window.history.length > 1) window.history.back();
  else go(parent);
}
