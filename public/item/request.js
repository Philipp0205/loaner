import { api } from "../api.js";
import { state } from "../state.js";
import { busy, h, toast } from "../util.js";
import { ITEM_COPY as COPY } from "./copy.js";

/** The dates and message form, hidden until the borrower taps Borrow. Submit lives in the sticky bar. */
export function requestForm(item, rerender) {
  const today = state.today;
  const from = h("input", { type: "date", id: "req-from", value: today, min: today, required: true });
  const until = h("input", { type: "date", id: "req-until", value: today, min: today, required: true });
  from.addEventListener("change", () => {
    until.min = from.value || today;
    if (until.value < from.value) until.value = from.value;
  });
  const message = h("textarea", { id: "req-message", maxlength: "280", placeholder: COPY.messageHint });
  const error = h("p", { class: "error-text", role: "alert" });
  const send = h("button", { class: "primary", type: "submit", form: "request-form", "aria-label": COPY.sendRequest }, COPY.sendRequest);
  const form = h("form", { class: "request-form", id: "request-form", hidden: true },
    h("div", { class: "dates" },
      h("label", { class: "date" }, h("span", null, COPY.from), from),
      h("label", { class: "date" }, h("span", null, COPY.until), until),
    ),
    h("label", { class: "field" }, h("span", null, COPY.message), message),
    error,
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    busy(send, async () => {
      try {
        await api("POST", `/api/items/${item.id}/requests`, { from: from.value, until: until.value, message: message.value });
        toast(COPY.requestSent);
        await rerender();
      } catch (e) {
        error.textContent = e.message;
      }
    });
  });
  return { form, send };
}

/** The one primary Borrow button. Tapping it shows the form and swaps itself for the send button. */
export function borrowButton(form, send, swapIn) {
  const button = h("button", { class: "primary", type: "button", "data-borrow-item": "" }, COPY.borrow);
  button.addEventListener("click", () => {
    form.hidden = false;
    swapIn(send);
    form.scrollIntoView?.({ block: "center" });
  });
  return button;
}
