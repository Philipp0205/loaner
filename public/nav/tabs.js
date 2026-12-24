/**
 * The bottom tabs, left to right. Shelf holds Mine and Shared (see nav/shelf.js). Scan is drawn raised and sits in the
 * middle because Shelf is drawn twice as wide (see SHELF_TAB and layout.css). Alerts is not a tab: it opens from the bell.
 */
export const TABS = [
  ["shelf", "Shelf"],
  ["scan", "Scan"],
  ["chat", "Chat"],
  ["you", "You"],
];

/** The id of the raised middle tab. */
export const SCAN_TAB = "scan";

/** The id of the wide first tab. */
export const SHELF_TAB = "shelf";

/** The badges on the bar: only Chat has one, the unread group messages. Alerts live on the header bell. */
export const tabBadges = (chatUnread) => ({ chat: chatUnread > 0 ? chatUnread : 0 });
