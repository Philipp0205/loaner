import { api } from "../api.js";
import { showSheet } from "../overlay.js";
import { go, state } from "../state.js";
import { busy, emptyState, h, toast } from "../util.js";
import { WANTED_COPY as C } from "./copy.js";

export const WANTED_MAX = 200;

/** One open request. `change` runs after a reply or a close, so the screen can redraw. */
export function wantedCard(w, change, { detail = false } = {}) {
  const who = w.mine ? C.askedByYou : C.askedBy(w.author.name);
  const replyLines = w.mine && w.replies.length
    ? h("ul", { class: "list", "data-wanted-replies": "" }, w.replies.map((r) => h("li", null, h("strong", null, C.hasIt(r.name)))))
    : null;
  const count = w.mine && !detail && w.replyCount ? h("p", { class: "muted small" }, C.repliesCount(w.replyCount)) : null;
  return h("article", { class: "card", "data-wanted": w.id },
    h("h3", { style: "margin:0" }, w.text),
    h("p", { class: "muted small", style: "margin:4px 0 0" }, who),
    w.mine ? (detail ? replyLines || h("p", { class: "muted" }, C.noReplies) : count) : null,
    h("div", { class: "row", style: "margin-top:8px;gap:8px" }, actions(w, change, detail)),
  );
}

function actions(w, change, detail) {
  if (w.closedAt) return h("span", { class: "muted small" }, C.closedNote);
  if (!w.mine) {
    return w.replied
      ? h("span", { class: "pill", "data-replied": "" }, C.youHaveIt)
      : h("button", { type: "button", class: "primary", "data-have-it": "", onclick: (e) => haveIt(e.currentTarget, w, change) }, C.haveIt);
  }
  return [
    detail ? h("button", { type: "button", "data-open-chat": "", onclick: () => go(`#/group/${w.groupId}/chat`) }, C.openChat)
      : h("button", { type: "button", "data-open-wanted": "", onclick: () => go(`#/wanted/${w.id}`) }, C.open),
    h("button", { type: "button", "data-close-wanted": "", onclick: (e) => closeIt(e.currentTarget, w, change) }, C.close),
  ];
}

function haveIt(button, w, change) {
  return busy(button, async () => {
    await api("POST", `/api/wanted/${w.id}/reply`);
    toast(C.sent);
    await change();
  });
}

function closeIt(button, w, change) {
  return busy(button, async () => {
    await api("POST", `/api/wanted/${w.id}/close`);
    toast(C.closed);
    await change();
  });
}

/** The Wanted section on Browse: a header with the ask button, then the open requests (or an empty state). */
export function wantedSection(group, onChange) {
  const mount = h("div", { class: "wanted-list" });
  const draw = ({ wanted }) => mount.replaceChildren(...(wanted.length
    ? wanted.map((w) => wantedCard(w, onChange))
    : [emptyState(C.emptyTitle, C.emptyText)]));
  api("GET", `/api/groups/${group.id}/wanted`).then(draw).catch((e) => mount.replaceChildren(h("p", { class: "error-text", role: "alert" }, e.message)));
  const ask = h("button", { type: "button", id: "wanted-ask", onclick: () => openPost(group, onChange) }, C.ask);
  return h("section", { id: "wanted", "data-wanted-section": "" },
    h("div", { class: "row", style: "justify-content:space-between;align-items:center" }, h("h2", null, C.section), state.groups.length ? ask : null),
    mount);
}

/** The "Does anyone have ...?" sheet. With one group there is no picker. The Browse group is the default. */
function openPost(group, onChange) {
  let control = null;
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }), h("h2", { id: "wanted-title" }, C.sheetTitle), h("p", { class: "muted small" }, C.sheetHelp));
  const box = h("textarea", { id: "wanted-text", rows: "3", maxlength: String(WANTED_MAX), placeholder: C.textPlaceholder });
  const pick = state.groups.length > 1
    ? h("select", { id: "wanted-group", "aria-label": C.groupLabel }, state.groups.map((g) => h("option", { value: g.id, selected: g.id === group.id }, g.name)))
    : null;
  const error = h("p", { class: "error-text", id: "wanted-error", role: "alert" });
  const send = h("button", { type: "submit", class: "primary block", id: "wanted-send" }, C.post);
  const form = h("form", { class: "ak-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "wanted-title", novalidate: true },
    head,
    h("div", { class: "ak-sheet-scroll" },
      pick ? h("label", { class: "field" }, h("span", null, C.groupLabel), pick) : null,
      h("label", { class: "field" }, h("span", null, C.textLabel), box),
      error),
    h("div", { class: "ak-sheet-dock" }, send));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!box.value.trim()) { error.textContent = C.needText; return; }
    send.disabled = true;
    send.textContent = C.posting;
    try {
      await api("POST", `/api/groups/${pick ? pick.value : group.id}/wanted`, { text: box.value });
      control?.close();
      toast(C.posted);
      await onChange();
    } catch (e) {
      error.textContent = e.message || "Could not post. Try again.";
      send.disabled = false;
      send.textContent = C.post;
    }
  });
  control = showSheet(form, { head, focus: box });
}
