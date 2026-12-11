import { api } from "../api.js";
import { go, state } from "../state.js";
import { fmtRange, h } from "../util.js";
import { openPost } from "../wanted/ui.js";
import { MASCOT_ART } from "./art.js";
import { MASCOT_COPY as C } from "./copy.js";
import { buildNeeds } from "./needs.js";

const DISMISS_KEY = "loaner_mascot_dismissed";
/** Fired by app.js after each background poll, so the bubble refreshes without a poller of its own. */
export const POLLED_EVENT = "loaner:polled";

/** The words of one entry, from the copy file. */
function textOf(entry) {
  if (entry.kind === "request") return C.requestText(entry.who, entry.thing, fmtRange(entry.from, entry.until));
  return C.wantedText(entry.who, entry.text);
}

/** Scrolls to a wanted card and flashes it. Does nothing when the card is not on this page. */
function showWanted(id) {
  const card = document.querySelector(`[data-wanted="${id}"]`);
  if (!card) return;
  card.scrollIntoView({ block: "center" });
  card.classList.add("wanted-flash");
  setTimeout(() => card.classList.remove("wanted-flash"), 2500);
}

/** What a tap on the bubble does: Requests for a request, the wanted card for a wanted post. */
function openEntry(entry) {
  if (entry.kind === "request") go("#/requests");
  else showWanted(entry.wantedId);
}

/** Loads both lists. A failed call counts as an empty list, so the mascot never breaks the Shelf. */
async function loadNeeds(group) {
  const [incoming, list] = await Promise.all([
    api("GET", "/api/requests").catch(() => ({ requests: [] })),
    api("GET", `/api/groups/${group.id}/wanted`).catch(() => ({ wanted: [] })),
  ]);
  return buildNeeds(incoming.requests, list.wanted);
}

/**
 * The mascot row at the top of the Shelf: the mascot button (it opens the Ask the group form) and either the
 * two-line hint or a speech bubble about the first thing someone needs from me. It refreshes on each app poll.
 */
export function mascotRow(group, onChange) {
  const AK = window.AppKit.mascot;
  const button = h("button", { type: "button", id: "wanted-ask", "data-mascot": "", "aria-label": C.buttonLabel, onclick: () => openPost(group, onChange) });
  const hint = h("div", { class: "mascot-hint", "data-mascot-hint": "" }, h("strong", null, C.hintTitle), h("span", null, C.hintSub));
  const row = h("div", { class: "mascot-row" }, button, hint);
  const mascot = AK.mount(button, { art: MASCOT_ART });
  let needs = [];

  /** Shows the first undismissed need, or the hint. The mood follows. */
  function paint() {
    const pick = AK.pure.pickBubble(needs, AK.pure.readDismissed(localStorage, DISMISS_KEY));
    mascot.setMood(AK.pure.moodFor({ bubble: !!pick, hour: new Date().getHours() }));
    if (!pick) { mascot.say(null); return; }
    mascot.say({
      text: textOf(pick.entry),
      more: pick.more ? C.more(pick.more) : "",
      dismissLabel: C.dismiss,
      onTap: () => openEntry(pick.entry),
      onDismiss: () => { AK.pure.addDismissed(localStorage, DISMISS_KEY, pick.entry.id); paint(); },
    });
  }

  async function refresh() {
    if (!state.user) return;
    needs = await loadNeeds(group);
    if (row.isConnected) paint();
  }

  /** The listener goes away on its own once the Shelf is no longer on screen. */
  function onPoll() {
    if (!row.isConnected) { document.removeEventListener(POLLED_EVENT, onPoll); mascot.destroy(); return; }
    refresh();
  }
  document.addEventListener(POLLED_EVENT, onPoll);
  paint();
  refresh();
  return row;
}
