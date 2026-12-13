import { state } from "../state.js";
import { fmtRange, h } from "../util.js";
import { openNeedsMenu } from "../needs/ui.js";
import { POLLED_EVENT, loadNeeds } from "../needs/load.js";
import { bubbleChoice } from "../needs/pure.js";
import { openPost } from "../wanted/ui.js";
import { MASCOT_ART } from "./art.js";
import { MASCOT_COPY as C } from "./copy.js";

const DISMISS_KEY = "loaner_mascot_dismissed";
const SHOWN_KEY = "loaner_mascot_bubble";
const SHOW_DELAY_MS = 1500;
const MAX_PER_DAY = 3;

/** The words of the bubble: the one entry, or a summary when several wanted posts are open. */
function textOf({ entry, wantedCount }) {
  if (entry.kind === "request") return C.requestText(entry.who, entry.thing, fmtRange(entry.from, entry.until));
  return wantedCount > 1 ? C.wantedMany(wantedCount) : C.wantedText(entry.who, entry.text);
}

/** Shows the speech bubble beside the button if today's automatic shows are not used up, and counts this one. */
function showBubble(button, choice, onTap) {
  const SB = window.AppKit.speechBubble;
  const shown = SB.pure.readShown(localStorage.getItem(SHOWN_KEY), new Date());
  if (!SB.pure.canShowToday(shown, MAX_PER_DAY)) return;
  localStorage.setItem(SHOWN_KEY, SB.pure.nextShown(shown));
  SB.show(button, { text: textOf(choice), label: C.bubbleLabel, onTap });
}

/**
 * The mascot row at the top of the Shelf: the mascot button (it opens the Ask the group form) and the two-line
 * hint. When someone needs something from me, 1.5 s after the Shelf shows a speech bubble appears beside the
 * mascot (at most 3 times a day). Tapping it opens the Requests and wanted sheet. Refreshes on each app poll.
 */
export function mascotRow(group, onChange) {
  const AK = window.AppKit.mascot;
  const button = h("button", { type: "button", id: "wanted-ask", "data-mascot": "", "aria-label": C.buttonLabel, onclick: () => openPost(group, onChange) });
  const hint = h("div", { class: "mascot-hint", "data-mascot-hint": "" }, h("strong", null, C.hintTitle), h("span", null, C.hintSub));
  const row = h("div", { class: "mascot-row" }, button, hint);
  const mascot = AK.mount(button, { art: MASCOT_ART });
  let loaded = null;
  let delayed = false;
  let shownOnce = false;

  /** The mood is excited while anything is open. */
  function paint() {
    mascot.setMood(AK.pure.moodFor({ bubble: !!loaded.needs.length, hour: new Date().getHours() }));
  }

  /** Shows the bubble once per Shelf visit, when the delay has passed and a need is loaded. */
  function maybeBubble() {
    if (shownOnce || !delayed || !loaded || !row.isConnected) return;
    const choice = bubbleChoice(loaded.needs, AK.pure.readDismissed(localStorage, DISMISS_KEY));
    if (!choice) return;
    shownOnce = true;
    showBubble(button, choice, () => openNeedsMenu(loaded.counts));
  }

  async function refresh() {
    if (!state.user) return;
    loaded = await loadNeeds(group);
    if (!row.isConnected) return;
    paint();
    maybeBubble();
  }

  /** The listener goes away on its own once the Shelf is no longer on screen. */
  function onPoll() {
    if (!row.isConnected) { document.removeEventListener(POLLED_EVENT, onPoll); window.AppKit.speechBubble.hide(); mascot.destroy(); return; }
    refresh();
  }
  document.addEventListener(POLLED_EVENT, onPoll);
  setTimeout(() => { delayed = true; maybeBubble(); }, SHOW_DELAY_MS);
  refresh();
  return row;
}
