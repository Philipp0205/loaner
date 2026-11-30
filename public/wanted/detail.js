import { api } from "../api.js";
import { icon } from "../icons.js";
import { go, redraw } from "../state.js";
import { h } from "../util.js";
import { WANTED_COPY as C } from "./copy.js";
import { wantedCard } from "./ui.js";

/** One wanted request: who asked, who has it, and (for the author) the chat and close buttons. Alerts open this. */
export async function renderWanted(id) {
  const { wanted } = await api("GET", `/api/wanted/${id}`);
  const back = h("button", { class: "icon-btn", type: "button", id: "wanted-back", "aria-label": C.back, onclick: () => (history.length > 1 ? history.back() : go("#/browse")) }, icon("back"));
  const head = h("div", { class: "thread-head" }, back, h("div", { class: "grow" }, h("h1", null, C.detailTitle)));
  return h("div", { "data-wanted-detail": id }, head, wantedCard(wanted, () => redraw(`#/wanted/${id}`), { detail: true }));
}
