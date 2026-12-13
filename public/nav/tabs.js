/** The bottom tabs, left to right. Scan sits in the middle and is drawn raised (see SCAN_TAB and layout.css). Alerts is not a tab: it opens from the bell. */
export const TABS = [
  ["mine", "Cellar"],
  ["shelf", "Shared"],
  ["scan", "Scan"],
  ["chat", "Chat"],
  ["you", "You"],
];

/** The id of the raised middle tab. */
export const SCAN_TAB = "scan";

/** The badges on the bar: only Chat has one, the unread group messages. Alerts live on the header bell. */
export const tabBadges = (chatUnread) => ({ chat: chatUnread > 0 ? chatUnread : 0 });
