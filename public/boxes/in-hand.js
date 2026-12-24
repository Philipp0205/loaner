import { api } from "../api.js";
import { closeThenGo } from "../labels/sheet.js";
import { photoEl } from "../photo.js";
import { showSheet } from "../overlay.js";
import { state } from "../state.js";
import { busy, h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { contentsSummary } from "./add/pure.js";
import { liftOut, putBack, release } from "./hand-flight.js";
import { handRole, placeholderLetter } from "./pure.js";

/** The photo (or the first letter), the name and a short status for the thing in hand. */
function info(insert, box) {
  const thumb = insert.hasPhoto ? photoEl(insert, "gap-sheet-photo", true) : h("div", { class: "gap-sheet-photo gap-sheet-placeholder" }, placeholderLetter(insert.name));
  const held = contentsSummary(insert.contents);
  return h("div", { class: "gap-sheet-info" }, thumb,
    h("div", null,
      h("h2", { id: "in-hand-title" }, insert.name),
      h("p", { class: "muted", "data-in-hand-status": "" }, box.mine ? COPY.slotIn : `${COPY.from(box.owner.name)}, ${COPY.slotIn}`),
      held ? h("p", { class: "muted small" }, COPY.holds(held.names, held.more)) : null));
}

/** The owner's buttons. Put back only closes the sheet: the thing never left the box, so nothing is saved. */
function ownerActions(insert, control, leave) {
  return [
    h("button", { type: "button", class: "primary", "data-in-hand-put-back": "", onclick: () => control().close() }, COPY.putBack),
    h("button", { type: "button", "data-in-hand-details": "", onclick: () => { leave(); closeThenGo(control(), `#/item/${insert.id}`); } }, COPY.details),
  ];
}

/** The dates and message step for one insert. Sends the usual item request. */
function requestStep(insert, control, leave) {
  const today = state.today;
  const from = h("input", { type: "date", id: "hand-from", value: today, min: today, required: true });
  const until = h("input", { type: "date", id: "hand-until", value: today, min: today, required: true });
  from.addEventListener("change", () => {
    until.min = from.value || today;
    if (until.value < from.value) until.value = from.value;
  });
  const message = h("textarea", { id: "hand-message", maxlength: "280", placeholder: COPY.sheetPlaceholder });
  const error = h("p", { class: "error-text", role: "alert" });
  const send = h("button", { class: "primary block", type: "submit", "data-in-hand-send": "" }, COPY.sheetSend);
  const form = h("form", { class: "request-form", "data-in-hand-form": "" },
    h("div", { class: "dates" }, h("label", { class: "date" }, h("span", null, COPY.sheetFrom), from), h("label", { class: "date" }, h("span", null, COPY.sheetUntil), until)),
    h("label", { class: "field" }, h("span", null, COPY.sheetMessage), message),
    error, send);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(send, async () => {
      try {
        await api("POST", `/api/items/${insert.id}/requests`, { from: from.value, until: until.value, message: message.value });
        leave();
        control().close();
        toast(COPY.sheetSent);
      } catch (e) {
        error.textContent = e.message;
      }
    });
  });
  return form;
}

/** The borrower's buttons: Borrow swaps the buttons for the dates step, Ask opens the message thread. */
function borrowerActions(insert, control, actions, leave) {
  const borrow = () => actions.replaceWith(requestStep(insert, control, leave));
  return [
    h("button", { type: "button", class: "primary", "data-in-hand-borrow": "", onclick: borrow }, COPY.borrow),
    h("button", { type: "button", "data-in-hand-ask": "", onclick: () => { leave(); closeThenGo(control(), `#/item/${insert.id}/messages`); } }, COPY.ask),
  ];
}

/**
 * The thing-in-hand sheet for an insert that is in the box. Tap only; it never changes the insert.
 * `source` is the tapped slot photo: a copy of it lifts into the sheet, and flies back when the sheet closes
 * with the person still on the box (Put back, backdrop, swipe, Escape, Back). Leaving for a page has no flight.
 */
export function openInHand(insert, box, source) {
  let sheetControl = null;
  let hand = null;
  let left = false;
  const control = () => sheetControl;
  const leave = () => { left = true; };
  const actions = h("div", { class: "gap-sheet-actions", "data-in-hand-actions": "" });
  actions.append(...(handRole(box, insert) === "owner" ? ownerActions(insert, control, leave) : borrowerActions(insert, control, actions, leave)));
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }));
  const sheet = h("div", { class: "ak-sheet gap-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "in-hand-title", "data-in-hand": "" },
    head, h("div", { class: "ak-sheet-scroll" }, info(insert, box), actions));
  sheetControl = showSheet(sheet, { head, onClose: () => { if (hand) (left ? release : putBack)(hand); } });
  const photo = sheet.querySelector(".gap-sheet-photo");
  if (sheetControl && source && photo) hand = liftOut(source, sheet, photo);
}
