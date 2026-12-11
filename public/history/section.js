import { h, fmtMoment, fmtRange } from "../util.js";
import { BOXES_COPY } from "../boxes/copy.js";
import { HISTORY_COPY } from "./copy.js";

/** The line under a borrower: the dates, then "On loan since" while out or "Returned" once back. */
export function historyLine(entry) {
  const status = entry.returnedAt ? HISTORY_COPY.returned(fmtMoment(entry.returnedAt)) : HISTORY_COPY.onLoanSince(fmtMoment(entry.handedOverAt));
  return `${fmtRange(entry.from, entry.until)}. ${status}`;
}

/** The History section of the item page. Everyone who can see the item sees it. Newest first. */
export function historySection(history) {
  return [
    h("h2", null, HISTORY_COPY.title),
    history.length
      ? h("ul", { class: "list", "data-history": "" }, history.map((entry) =>
          h("li", null, h("strong", null, entry.borrower.name), entry.box ? h("span", { class: "muted small", "data-history-box": "" }, ` \u00b7 ${BOXES_COPY.viaBox(entry.box.name)}`) : null, h("div", { class: "muted small" }, historyLine(entry)))))
      : h("p", { class: "muted", "data-history-empty": "" }, HISTORY_COPY.empty),
  ];
}
