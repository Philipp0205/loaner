/** With one group (or none) there is nothing to pick, so the name shows as plain text. */
export const hasMenu = (groups) => (groups || []).length > 1;

/**
 * The menu rows: one per group, in the order of `groups`. `chats` (the newer list from the poll) wins over
 * `groups` for the unread count, because loadGroups only runs on a full refresh.
 */
export function menuItems(groups, chats, currentId) {
  const fresh = new Map((chats || []).map((chat) => [chat.id, Number(chat.unreadChat) || 0]));
  return (groups || []).map((group) => ({
    id: group.id,
    name: group.name,
    current: group.id === currentId,
    unread: fresh.has(group.id) ? fresh.get(group.id) > 0 : (Number(group.unreadChat) || 0) > 0,
  }));
}

/** True when a group other than the current one has unread chat: the dot on the closed button. */
export const otherUnread = (items) => items.some((item) => !item.current && item.unread);

/**
 * Which menu row gets focus after a key. Arrows wrap around, Home and End jump. Any other key keeps `index`.
 * Pure so a unit test can pin it.
 */
export function focusAfter(key, index, count) {
  if (count <= 0) return -1;
  if (key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowUp") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return index;
}
