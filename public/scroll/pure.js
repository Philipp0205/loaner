/**
 * What kind of navigation this is, from the history entry's id (see scroll/memory.js).
 * "tab": a tap on a tab bar button (the bar restores its own tab scroll).
 * "push": a new history entry (a link, a button). It starts at the top.
 * "same": the entry already on screen drawn again (a refresh or a redraw after an action). It starts at the top.
 * "traversal": another entry that was visited before (back, forward, swipe back). It gets its scroll back.
 */
export function navKind({ tapped, entryId, lastId }) {
  if (tapped) return "tab";
  if (!entryId) return "push";
  return entryId === lastId ? "same" : "traversal";
}

/** A fresh id for a history entry. `counter` keeps two ids made in the same millisecond apart. */
export const makeEntryId = (now, counter) => `${now.toString(36)}-${counter}`;
