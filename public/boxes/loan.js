import { api } from "../api.js";
import { showSheet } from "../overlay.js";
import { state } from "../state.js";
import { busy, fmtMoment, fmtRange, h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { loanPlan, slotCounts } from "./pure.js";

/** The sticky bottom bar for a non-owner: how many inserts are in, and the main action. */
export function loanBar(box) {
  const { total, inside } = slotCounts(box.inserts);
  const button = h("button", { class: "primary", type: "button", "data-borrow-box": "", disabled: inside === 0, onclick: () => openSheet(box) }, COPY.borrowWhole);
  return h("div", { class: "bar", "data-bar": "" },
    h("div", { class: "left" }, h("div", { class: "amt" }, COPY.barFree), h("div", { class: "sub", "data-bar-sub": "" }, COPY.barSub(inside, total))),
    button);
}

/** The dates, message and send button of the sheet. Returns the form node and a submit function. */
function sheetForm(box, onSent, onDates) {
  const today = state.today;
  const from = h("input", { type: "date", id: "box-from", value: today, min: today, required: true });
  const until = h("input", { type: "date", id: "box-until", value: today, min: today, required: true });
  from.addEventListener("change", () => {
    until.min = from.value || today;
    if (until.value < from.value) until.value = from.value;
    onDates(from.value, until.value);
  });
  until.addEventListener("change", () => onDates(from.value, until.value));
  const message = h("textarea", { id: "box-message", maxlength: "280", placeholder: COPY.sheetPlaceholder });
  const error = h("p", { class: "error-text", role: "alert" });
  const send = h("button", { class: "primary block", type: "submit", "data-send-box": "" }, COPY.sheetSend);
  const form = h("form", { class: "request-form", id: "box-request-form" },
    h("div", { class: "dates" }, h("label", { class: "date" }, h("span", null, COPY.sheetFrom), from), h("label", { class: "date" }, h("span", null, COPY.sheetUntil), until)),
    h("label", { class: "field" }, h("span", null, COPY.sheetMessage), message),
    error, send);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(send, async () => {
      try {
        await api("POST", `/api/boxes/${box.id}/requests`, { from: from.value, until: until.value, message: message.value });
        onSent();
      } catch (e) {
        error.textContent = e.message;
      }
    });
  });
  return form;
}

/** The sheet: which inserts come along for the chosen dates and which stay behind, then dates and a message. */
export function openSheet(box) {
  let control = null;
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }), h("h2", { id: "box-sheet-title" }, COPY.sheetTitle(box.name)));
  const lines = h("div", { class: "plan-lines", "data-sheet-plan": "" });
  // The server decides per date range, so the sheet asks it. A stale answer (dates changed meanwhile) is ignored.
  let latest = 0;
  const showPlan = (included, behind) => lines.replaceChildren(...[
    included.length ? h("p", { "data-sheet-included": "" }, COPY.sheetIncluded(included)) : h("p", null, COPY.sheetNothing),
    behind.length ? h("p", { class: "muted", "data-sheet-behind": "" }, COPY.sheetBehind(behind)) : null,
  ].filter(Boolean));
  const plan = loanPlan(box.inserts);
  showPlan(plan.included, plan.behind);
  const refresh = async (from, until) => {
    latest += 1;
    const mine = latest;
    if (!from || !until || until < from) return;
    try {
      const res = await api("GET", `/api/boxes/${box.id}/preview?from=${from}&until=${until}`);
      if (mine === latest) showPlan(res.included, res.stayedBehind);
    } catch {
      /* the sheet keeps the last plan; the send reports any real problem */
    }
  };
  const form = sheetForm(box, () => {
    control?.close();
    toast(COPY.sheetSent);
  }, refresh);
  const sheet = h("div", { class: "ak-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "box-sheet-title" }, head, h("div", { class: "ak-sheet-scroll" }, lines, form));
  control = showSheet(sheet, { head });
  refresh(state.today, state.today);
}

/** The Loan history card: the whole-box loans that were handed over, newest first. */
export function historyCard(box) {
  const rows = box.history.map((entry) => h("li", { "data-box-history-row": entry.requestId },
    h("strong", null, entry.borrower.name),
    h("div", { class: "muted small" }, `${fmtRange(entry.from, entry.until)}. ${entry.returnedAt ? `Returned ${fmtMoment(entry.returnedAt)}` : `On loan since ${fmtMoment(entry.handedOverAt)}`}`)));
  return h("section", { class: "card box-history", "data-box-history": "" },
    h("h2", null, COPY.historyHeading),
    rows.length ? h("ul", { class: "list" }, rows) : h("p", { class: "muted", "data-box-history-empty": "" }, COPY.historyEmpty));
}
