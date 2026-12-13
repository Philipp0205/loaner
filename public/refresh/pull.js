import { inModal, onChatScreen, redrawable } from "./pure.js";

/**
 * Pull to refresh for the signed-in app. The gesture, the resistance and the spinner all come from the kit's
 * AppKit.pullToRefresh, bound to the page. This only decides what a refresh does:
 *   refreshAll()     reload the shared state and redraw the current screen
 *   refreshShared()  reload the shared state only (badge, groups), used when a redraw would lose work
 * A redraw is skipped on the camera and item forms, and after the person typed on this screen.
 * `updates` (optional) is the AppKit.sw.autoReload handle: a pull also checks for a new build and holds the spinner for it.
 * `onError` runs when a refresh fails. bind() is safe to call again, unbind() on leaving the main app.
 */
export function createPullRefresh({ refreshAll, refreshShared, hash, onError, updates }) {
  let handle = null;
  let typed = false;

  const refreshData = async () => {
    try {
      await (redrawable(hash()) && !typed ? refreshAll() : refreshShared());
    } catch {
      onError();
    }
  };
  // Looks for a new build. Errors are ignored: they never show the error toast.
  const checkBuild = async () => {
    try {
      await updates.checkNow({ force: true });
    } catch {
      /* no new build is not an error */
    }
  };
  // Data and build check run together. A new build reloads the page only after both settle, spinner still up.
  const run = async () => {
    if (!updates) return refreshData();
    const release = updates.holdReload();
    try {
      await Promise.all([refreshData(), checkBuild()]);
    } finally {
      release();
    }
  };
  const onInput = () => { typed = true; };
  // Runs first (capture) and keeps the touch from the kit in a sheet, the photo viewer or on the group chat screen.
  const shield = (event) => { if (inModal(event.target) || onChatScreen(hash())) event.stopPropagation(); };

  return {
    bind() {
      if (handle) return;
      document.addEventListener("touchstart", shield, { capture: true, passive: true });
      document.addEventListener("input", onInput, true);
      // app-kit 0.9 holds the spinner for at least 700 ms by default. minMs: 0 hides it as soon as the refresh settles, as before.
      handle = window.AppKit.pullToRefresh({ onRefresh: run, threshold: 70, minMs: 0 });
    },
    unbind() {
      if (!handle) return;
      handle.destroy();
      handle = null;
      document.removeEventListener("touchstart", shield, true);
      document.removeEventListener("input", onInput, true);
    },
    /** Call when a new screen is on show: nothing typed on it yet. */
    screenShown() {
      typed = false;
    },
  };
}
