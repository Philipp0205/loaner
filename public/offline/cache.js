// What this phone remembers: GET replies, thumbnails and the label map. All of it is per person.
import { all, del, get, put } from "./idb.js";

const LABELS = "labels";

/** The cached JSON of a GET path, or null. */
export async function readCached(path) {
  const row = await get("responses", path);
  return row ? row.data : null;
}

export const saveResponse = (path, data) => put("responses", path, { t: Date.now(), data });

/** How many ms ago a GET path was saved, or Infinity when it was never saved. */
export async function ageOf(path) {
  const row = await get("responses", path);
  return row ? Date.now() - row.t : Infinity;
}

/** The cached thumbnail blob of a photo path (with ?thumb=1), or null. */
export const cachedThumb = (path) => get("thumbs", path);

export const saveThumb = (path, blob) => put("thumbs", path, blob);

export const forgetThumb = (path) => del("thumbs", path);

/** Stores the label map: [{ token, code, boxId }]. */
export const saveLabels = (list) => put("meta", LABELS, list || []);

/** The box id of a scanned token or typed code (spaces and dashes ignored, any case), or null. */
export async function boxIdForLabel(tokenOrCode) {
  const list = (await get("meta", LABELS)) || [];
  const typed = String(tokenOrCode).toUpperCase().replace(/[\s-]+/g, "");
  const hit = list.find((label) => label.token === tokenOrCode || label.code === typed);
  return hit ? hit.boxId : null;
}

/** How many responses are cached (used by tests and the pre-warm). */
export const cachedCount = async () => (await all("responses")).length;
