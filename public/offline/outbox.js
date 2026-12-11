// The outbox: writes made offline, kept in order until they are sent. The queue, the retries and the
// single drain are the app kit's; this file adds the Boxophil token, the conflict note and the redraw.
import { toast } from "../util.js";
import { OFFLINE_COPY } from "./copy.js";
import { db } from "./idb.js";
import { markOffline, markOnline, net } from "./net.js";
import { nextDelay, outcome } from "./pure.js";

const TOKEN_KEY = "loaner_token";

/** One record to the server with its idempotency key. Status 0 means the network failed. */
async function send(record) {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return 0;
  const headers = { authorization: `Bearer ${token}`, "Idempotency-Key": record.key, "content-type": "application/json" };
  try {
    const res = await fetch(record.path, { method: record.method, headers, body: JSON.stringify(record.body) });
    markOnline();
    return res.status;
  } catch {
    markOffline();
    return 0;
  }
}

export const outbox = window.AppKit.offline.outbox({
  store: db,
  net,
  send,
  classify: outcome,
  delays: [nextDelay(1), nextDelay(2), nextDelay(3)],
  // A dropped write gets a short note. The server state stays.
  onConflict: (record) => toast(OFFLINE_COPY.conflict(record.label), "error"),
  // Redraw the screen from the server now that nothing is waiting.
  onDrained: () => window.dispatchEvent(new HashChangeEvent("hashchange")),
});

export const enqueue = (record) => outbox.add(record);
export const pending = () => outbox.list();
export const count = () => outbox.count();
export const drain = () => outbox.drain();

/** Drains on coming online, focus, becoming visible, every 20 s, and once now. Starts only once. */
export const startSync = () => outbox.start();
