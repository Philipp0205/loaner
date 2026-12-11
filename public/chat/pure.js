/** Fired on document when the unread counts changed locally, so app.js repaints the bar and the bell. */
export const UNREAD_EVENT = "loaner:unread";

/** The hash of a group's chat screen. */
export const chatHash = (groupId) => `#/group/${groupId}/chat`;

/** The Chat tab badge: every unread group message across my groups. */
export function totalUnread(chats) {
  return (chats || []).reduce((sum, chat) => sum + (Number(chat.unreadChat) || 0), 0);
}
