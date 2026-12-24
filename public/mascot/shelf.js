import { h } from "../util.js";
import { openPost } from "../wanted/ui.js";
import { MASCOT_ART } from "./art.js";
import { MASCOT_COPY as C } from "./copy.js";

/** The mascot for an empty Shared tab. Tapping it opens the Ask the group form. */
export function emptyMascot(group, onChange) {
  const button = h("button", { type: "button", "data-mascot": "", "aria-label": C.buttonLabel, onclick: () => openPost(group, onChange) });
  const mascot = window.AppKit.mascot.mount(button, { art: MASCOT_ART });
  const wrap = h("div", { class: "mascot-empty" }, button);
  // Frees the mascot's listeners once the empty state is replaced or the screen changes.
  new MutationObserver((_, observer) => {
    if (wrap.isConnected) return;
    observer.disconnect();
    mascot.destroy();
  }).observe(document.body, { childList: true, subtree: true });
  return wrap;
}
