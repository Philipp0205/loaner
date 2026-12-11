// Shows the kit's offline pill once someone is signed in. Mounted once.
import { toast } from "../util.js";
import { OFFLINE_COPY } from "./copy.js";
import { net } from "./net.js";
import { outbox } from "./outbox.js";

let handle = null;

/** The toast after a write: the offline note when the write only waits on this phone, else the usual text. */
export function toastSaved(result, normal) {
  toast(result && result.queued ? OFFLINE_COPY.savedOffline : normal);
}

/** Mounts the pill with Boxophil's words. Safe to call on every screen. */
export function startOfflineStatus() {
  if (handle) return;
  handle = window.AppKit.offlineStatus.mount({
    outbox,
    net,
    copy: { offline: OFFLINE_COPY.offline, pending: OFFLINE_COPY.pending, synced: OFFLINE_COPY.synced },
  });
}
