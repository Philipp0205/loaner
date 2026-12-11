import { OFFLINE_COPY } from "./offline/copy.js";
import { boxIdForLabel, cachedThumb, readCached, saveResponse, saveThumb } from "./offline/cache.js";
import { clearAll } from "./offline/idb.js";
import { isOffline, markOffline, markOnline } from "./offline/net.js";
import { count, drain, enqueue, pending } from "./offline/outbox.js";
import { applyPending, isQueueable, makeRecord } from "./offline/pure.js";

const KEY = "loaner_token";

export const getToken = () => localStorage.getItem(KEY);

/**
 * The saved list copies (AppKit.swr) belong to one person, so they go whenever the token changes
 * (sign in, sign out, a 401) and after any write, so a list never shows what the write just changed.
 */
function forgetLists() {
  window.AppKit?.swr?.clear();
}

export const setToken = (token) => {
  forgetLists();
  thumbs.clear();
  // The offline copy (cache and outbox) is per person, so it goes when the token changes.
  if ((token || null) !== getToken()) clearAll();
  if (token) localStorage.setItem(KEY, token);
  else localStorage.removeItem(KEY);
};

/** The browser says there is no connection at all. */
const hardOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** A label path (scan or typed code) names a box by token or code. Returns the cached box page path, or null. */
async function labelBoxPath(path) {
  const match = /^\/api\/labels\/(?:code\/)?([^/?]+)$/.exec(path);
  if (!match) return null;
  const id = await boxIdForLabel(decodeURIComponent(match[1]));
  return id ? `/api/boxes/${id}` : null;
}

/** A GET answered from this phone: the cached reply with queued changes laid over it, or an offline error. */
async function readOffline(path) {
  let data = await readCached(path);
  let shown = path;
  if (!data) {
    shown = await labelBoxPath(path);
    data = shown ? await readCached(shown) : null;
  }
  if (!data) {
    const error = new Error(OFFLINE_COPY.cannotReach);
    error.offline = true;
    throw error;
  }
  return applyPending(shown, data, await pending());
}

/** Keeps a write on this phone until sync can send it. */
async function queueWrite(method, path, body, key) {
  await enqueue(makeRecord({ method, path, body, key, at: Date.now(), label: body && body.item && body.item.name }));
  forgetLists();
  if (!isOffline()) drain();
  return { ok: true, queued: true };
}

/** A fresh GET reply: remember it, and show it with any queued changes laid over it. */
async function keepFresh(path, data) {
  if (!data || path.startsWith("/api/auth/")) return data;
  // The copy is written in the background: IndexedDB keeps the order, and the screen does not wait for it.
  saveResponse(path, data);
  return (await count()) > 0 ? applyPending(path, data, await pending()) : data;
}

/**
 * JSON call. `raw` sends a Blob as is (photo upload). Throws Error with .status on a failure.
 * A 401 on a signed-in call means the device token is gone, so the app returns to the welcome screen.
 * Offline: a GET is answered from the saved copy, a cellar write (see offline/pure.js) waits in the outbox
 * and returns { ok: true, queued: true }, anything else fails with a plain message. A network error never signs out.
 */
export async function api(method, path, body, raw) {
  const headers = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  const queueable = !raw && method !== "GET" && isQueueable(method, path, body);
  const key = queueable ? crypto.randomUUID() : null;
  if (queueable) headers["Idempotency-Key"] = key;
  if (queueable && (isOffline() || (await count()) > 0)) return queueWrite(method, path, body, key);
  if (hardOffline()) {
    if (method === "GET") return readOffline(path);
    throw new Error(OFFLINE_COPY.needsConnection);
  }
  let payload;
  if (raw) {
    payload = raw;
    headers["content-type"] = raw.type;
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["content-type"] = "application/json";
  }
  let res;
  try {
    res = await fetch(path, { method, headers, body: payload });
  } catch {
    markOffline();
    if (method === "GET") return readOffline(path);
    if (queueable) return queueWrite(method, path, body, key);
    throw new Error(OFFLINE_COPY.cannotReach);
  }
  markOnline();
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith("/api/auth/")) {
      setToken(null);
      location.replace("/");
    }
    const error = new Error((data && data.error) || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  if (method !== "GET") forgetLists();
  return method === "GET" ? keepFresh(path, data) : data;
}

/** The photo as a blob, without the saved-copy rules of a thumbnail. Needs the bearer token. */
async function loadBlob(path) {
  const thumb = path.includes("?thumb=1");
  if (!hardOffline()) {
    try {
      const res = await fetch(path, { headers: { authorization: `Bearer ${getToken()}` } });
      markOnline();
      if (!res.ok) return null;
      const blob = await res.blob();
      if (thumb) saveThumb(path, blob);
      return blob;
    } catch {
      markOffline();
    }
  }
  return cachedThumb(thumb ? path : `${path}?thumb=1`);
}

const thumbs = new Map();

/** A thumbnail of a photo id never changes, so a saved copy, or one already asked for, is reused. */
function fetchThumb(path) {
  if (!thumbs.has(path)) {
    const made = cachedThumb(path).then((kept) => kept || loadBlob(path));
    thumbs.set(path, made);
    made.then((blob) => blob || thumbs.delete(path));
  }
  return thumbs.get(path);
}

/**
 * The photo as a blob. Needs the bearer token, so an <img src> cannot fetch it.
 * A thumbnail is kept on this phone. With no connection the saved thumbnail answers, and a full-size
 * photo falls back to the saved thumbnail of the same photo.
 */
export function fetchBlob(path) {
  return path.includes("/photos/") && path.includes("?thumb=1") ? fetchThumb(path) : loadBlob(path);
}
