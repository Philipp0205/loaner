/** Every string the group chat shows. */
export const CHAT_COPY = {
  title: "Group chat",
  mute: "Mute",
  unmute: "Unmute",
  muteHint: "Mute this chat. You will not get notifications for it.",
  unmuteHint: "Unmute this chat to get notifications again.",
  nowMuted: "Group chat muted",
  nowUnmuted: "Group chat unmuted",
  // The Chat tab: its title and the state with no groups.
  listTitle: "Chat",
  listEmptyTitle: "No group chats yet",
  listEmptyText: "Create or join a group and its chat shows up here.",
};

/** The strings of the chat room module (AppKit.chatRoom copy option). Keys are the module's own. */
export const ROOM_COPY = {
  placeholder: "Message",
  send: "Send",
  sending: "Sending...",
  failed: "Not sent. Tap to retry.",
  empty: "No messages yet. Say hello.",
  you: "You",
  edited: "edited",
  deleted: "Message deleted",
  react: "React",
  reply: "Reply",
  copy: "Copy",
  copied: "Copied",
  edit: "Edit",
  del: "Delete",
  save: "Save",
  cancel: "Cancel",
  editLabel: "Edit message",
  cancelReply: "Cancel reply",
  deleteConfirm: "Delete this message? It is removed for everyone in the chat.",
  quoteGone: "Original message deleted",
  today: "Today",
  yesterday: "Yesterday",
  reactFailed: "Could not save that reaction.",
  editFailed: "Could not save that edit.",
  deleteFailed: "Could not delete that message.",
  mentionsLabel: "Mention a member",
};

/** The label of an unread badge, for assistive tech. */
export function unreadLabel(count) {
  return count === 1 ? "1 unread message" : `${count} unread messages`;
}

/** The number in the badge. Long counts are cut so the badge stays small. */
export function badgeText(count) {
  return count > 99 ? "99+" : String(count);
}
