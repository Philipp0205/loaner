import { api } from "../api.js";
import { alertsBell, tabHead } from "../alerts/bell.js";
import { groupSwitcher } from "../groups/switcher.js";
import { currentGroup, go, state } from "../state.js";
import { emptyState, h, toast } from "../util.js";
import { CHAT_COPY, ROOM_COPY } from "./copy.js";
import { UNREAD_EVENT, totalUnread } from "./pure.js";

let active = null;

/** Stops the chat poller and removes its pane. Safe to call any time; app.js calls it whenever the route changes. */
export function stopChat() {
  if (active) active.destroy();
  active = null;
}

/** The mute button. `set(muted)` updates its label and state. */
function muteControl(groupId, startMuted) {
  let muted = startMuted;
  const button = h("button", { type: "button", id: "chat-mute", class: "chat-mute" });
  const draw = () => {
    button.textContent = muted ? CHAT_COPY.unmute : CHAT_COPY.mute;
    button.setAttribute("aria-pressed", muted ? "true" : "false");
    button.setAttribute("title", muted ? CHAT_COPY.unmuteHint : CHAT_COPY.muteHint);
  };
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const res = await api("POST", `/api/groups/${encodeURIComponent(groupId)}/chat/mute`, { muted: !muted });
      muted = res.muted;
      draw();
      toast(muted ? CHAT_COPY.nowMuted : CHAT_COPY.nowUnmuted);
    } catch (error) {
      toast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
  draw();
  return { button, set: (value) => { muted = value; draw(); } };
}

/** Mounts the chat room once the screen is in the page, so its first scroll to the bottom has a real height. */
function mountWhenAttached(screen, host, options) {
  const until = Date.now() + 3000;
  const tick = () => {
    if (screen.isConnected) active = window.AppKit.chatRoom.mount(host, options);
    else if (Date.now() < until) requestAnimationFrame(tick);
  };
  tick();
}

/** The API path of one message in a group's chat. */
const messagePath = (base, id) => `${base}/messages/${encodeURIComponent(id)}`;

/** Opening a thread marks it read on the server. Drop its count here too, and tell app.js so the Chat badge follows. */
function clearUnread(groupId) {
  for (const list of [state.groups, state.chats]) list.forEach((item) => { if (item.id === groupId) item.unreadChat = 0; });
  state.chatUnread = totalUnread(state.chats.length ? state.chats : state.groups);
  document.dispatchEvent(new Event(UNREAD_EVENT));
}

/**
 * The group chat screen for #/group/:id/chat. The first read happens here, so a group that is not yours
 * (a 404) shows the usual error and retry. The kit pane then loads, polls and sends.
 */
export async function renderChat(groupId) {
  stopChat();
  const base = `/api/groups/${encodeURIComponent(groupId)}/chat`;
  let first = await api("GET", base);
  clearUnread(groupId);
  const mute = muteControl(groupId, first.muted);

  let latestMembers = first.members || [];
  const load = async () => {
    const thread = first || (await api("GET", base));
    first = null;
    latestMembers = thread.members || latestMembers;
    mute.set(thread.muted);
    return thread;
  };
  const head = h("div", { class: "thread-head" },
    h("h1", { class: "sr-only" }, CHAT_COPY.listTitle),
    h("div", { class: "grow" }, groupSwitcher(() => go("#/chat")) || h("span", { class: "group-switch-name" }, CHAT_COPY.title)),
    mute.button,
    alertsBell(),
  );
  const host = h("div", { class: "chat-host" });
  const screen = h("div", { class: "chat-screen" }, head, host);

  mountWhenAttached(screen, host, {
    meId: state.user.id,
    load,
    members: () => latestMembers,
    send: async (text, extra) => (await api("POST", base, extra ? { text, replyTo: extra.replyTo } : { text })).message,
    react: (id, emoji, on) => api("POST", `${messagePath(base, id)}/reactions`, { emoji, on }),
    edit: async (id, text) => (await api("PATCH", messagePath(base, id), { text })).message,
    remove: (id) => api("DELETE", messagePath(base, id)),
    markRead: () => api("POST", `${base}/read`, {}),
    copy: ROOM_COPY,
  });
  return screen;
}

/**
 * The Chat tab (#/chat): the chat of the selected group, straight away. With no groups it shows the empty state.
 * The group switcher in the header changes the selected group for the whole app.
 */
export async function renderChatTab() {
  if (!state.groupId || !currentGroup()) {
    return h("div", null, tabHead(CHAT_COPY.listTitle), emptyState(CHAT_COPY.listEmptyTitle, CHAT_COPY.listEmptyText));
  }
  return renderChat(state.groupId);
}
