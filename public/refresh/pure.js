// Screens that hold work a redraw would throw away: the camera, Scan and the add and edit item forms.
const KEEP_AS_IS = [/^#\/mine\/new(\/|$)/, /^#\/mine\/edit\//, /^#\/scan$/];

/** True when a pull may redraw the screen at `hash`. Elsewhere a pull only refreshes the shared state. */
export const redrawable = (hash) => !KEEP_AS_IS.some((pattern) => pattern.test(hash));

// The chat routes (the Chat tab and a group's chat link): the thread has its own scroller and polling, so a pull there is never a page refresh.
const CHAT_ROUTE = /^#\/(chat|group\/[^/]+\/chat)\/?$/;

/** True on the chat screen (#/chat or #/group/:id/chat). The whole screen counts, banner and header included. */
export const onChatScreen = (hash) => CHAT_ROUTE.test(hash);

/**
 * May the app reload itself for a new build right now? Never while the person is typing, on the camera and
 * item forms, or on the chat screen with text in its composer. `state` is plain data: { typing, hash, composerText }.
 */
export function canReload({ typing, hash, composerText }) {
  if (typing || !redrawable(hash)) return false;
  return !(onChatScreen(hash) && String(composerText || "").trim() !== "");
}

/** True when a touch started inside something modal (an open sheet, the photo viewer), where a pull must not start. */
export function inModal(target, root = document.documentElement) {
  return root.classList.contains("ak-sheet-open") || !!target?.closest?.(".pv");
}
