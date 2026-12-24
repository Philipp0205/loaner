import { icon } from "../icons.js";
import { showSheet } from "../overlay.js";
import { afterClose, closeThenGo } from "../labels/sheet.js";
import { currentGroup, go, redraw, state } from "../state.js";
import { h } from "../util.js";
import { tabHead } from "../alerts/bell.js";
import { openPost, wantedSection } from "../wanted/ui.js";
import { NEEDS_COPY as C } from "./copy.js";
import { POLLED_EVENT, loadNeeds } from "./load.js";
import { badgeText, menuRows } from "./pure.js";

/** One sheet row: the name, its count, and the screen it opens once the sheet is closed. */
function menuRow(row, control) {
  const count = h("span", { class: "ak-badge needs-row-count" }, badgeText(row.count));
  return h("button", { type: "button", class: "needs-row", "data-needs-row": row.key, onclick: () => closeThenGo(control(), row.hash) },
    h("span", { class: "needs-row-name" }, C[row.key]), row.count ? count : null);
}

/** The "Ask the group" row: closes the sheet, then opens the same form as the Wanted screen. */
function askRow(control) {
  const again = () => redraw(window.location.hash || "#/shelf");
  return h("button", { type: "button", class: "needs-row", "data-needs-ask": "", onclick: () => afterClose(control(), () => { const group = currentGroup(); if (group) openPost(group, again); }) },
    h("span", { class: "needs-row-name" }, C.askRow));
}

/** The "Requests and wanted" sheet: its two rows, then Ask the group. */
export function openNeedsMenu(counts) {
  let control = null;
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }), h("h2", { id: "needs-title" }, C.sheetTitle));
  const rows = menuRows(counts).map((row) => menuRow(row, () => control));
  const sheet = h("div", { class: "ak-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "needs-title" },
    head, h("div", { class: "ak-sheet-scroll" }, rows, askRow(() => control)));
  control = showSheet(sheet, { head });
}

/**
 * The icon button next to the bell. Its badge counts what needs me (requests plus open wanted posts) and fills
 * in after the fetch, so the Shelf never waits. It refreshes on each app poll and opens the sheet.
 */
export function needsButton(group) {
  let counts = { requests: 0, wanted: 0, total: 0 };
  const badge = h("span", { class: "ak-badge needs-badge", role: "img", "data-needs-count": "", hidden: true });
  const button = h("button", { type: "button", class: "icon-btn needs-btn", "data-needs-menu": "", "aria-label": C.menuLabel, onclick: () => openNeedsMenu(counts) },
    icon("requests"), badge);

  async function refresh() {
    if (!state.user) return;
    counts = (await loadNeeds(group)).counts;
    badge.hidden = counts.total === 0;
    badge.textContent = badgeText(counts.total);
    badge.setAttribute("aria-label", C.menuCount(counts.total));
  }

  /** The listener goes away on its own once the Shelf is no longer on screen. */
  function onPoll() {
    if (!button.isConnected) { document.removeEventListener(POLLED_EVENT, onPoll); return; }
    refresh();
  }
  document.addEventListener(POLLED_EVENT, onPoll);
  refresh();
  return button;
}

/** The Wanted screen (#/wanted): the wanted cards that used to sit on the Shelf, the Ask the group button, a back button. */
export function renderWantedScreen() {
  const group = currentGroup();
  const back = h("button", { class: "icon-btn", type: "button", id: "wanted-screen-back", "aria-label": C.back, onclick: () => go("#/shelf") }, icon("back"));
  const head = tabHead(C.wantedTitle, back);
  if (!group) return h("div", null, head);
  const again = () => redraw("#/wanted");
  const ask = h("button", { type: "button", class: "primary", id: "wanted-screen-ask", onclick: () => openPost(group, again) }, C.ask);
  return h("div", null, head, h("div", { class: "row", style: "margin:8px 0" }, ask), wantedSection(group, again));
}
