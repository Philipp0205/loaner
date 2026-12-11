// Pre-warm: while online, keep the cellar, every box and the photo thumbnails on this phone, so a box that was
// never opened before still opens in a cellar with no connection. Runs after the Shelf or Cellar has drawn.
import { api, fetchBlob, getToken } from "../api.js";
import { currentGroup } from "../state.js";
import { ageOf, readCached, saveLabels } from "./cache.js";
import { get, put } from "./idb.js";
import { isOffline } from "./net.js";

const META_KEY = "prewarmedAt";
const EVERY_MS = 10 * 60 * 1000;
const RECENT_MS = 2 * 60 * 1000;
const START_DELAY_MS = 6000;
const MAX_BOXES = 60;
const MAX_THUMBS = 300;
const PARALLEL = 3;

let running = false;

/** Runs `job` over the items, `PARALLEL` at a time. A failed job is skipped. */
async function pool(items, job) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) await job(queue.shift()).catch(() => {});
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
}

/** The boxes and inserts named in a cellar reply or a group shelf reply. */
export function collect(data) {
  const boxes = [];
  const inserts = [];
  const shelves = data && Array.isArray(data.shelves) ? data.shelves : [data || {}];
  for (const shelf of shelves) {
    inserts.push(...(shelf.inserts || shelf.loose || []));
    for (const box of shelf.boxes || []) {
      boxes.push(box.id);
      inserts.push(...(box.inserts || []));
    }
  }
  return { boxes: boxes.filter(Boolean), inserts };
}

/** The thumbnail paths of every photo of the inserts (the first photo when the ids are not known). */
export function thumbPaths(inserts) {
  const paths = new Set();
  for (const insert of inserts) {
    if (!insert || !insert.hasPhoto) continue;
    const ids = insert.photoIds && insert.photoIds.length ? insert.photoIds : [null];
    for (const photoId of ids) paths.add(`/api/items/${insert.id}/${photoId ? `photos/${photoId}` : "photo"}?thumb=1`);
  }
  return [...paths].slice(0, MAX_THUMBS);
}

/** A GET that is skipped when the screen just made it (saved in the last two minutes): the saved reply is used. */
async function fresh(path) {
  if ((await ageOf(path)) < RECENT_MS) return readCached(path);
  return api("GET", path);
}

/** Every GET the screens need, then the thumbnails and the label map. */
async function warm() {
  const cellar = collect(await fresh("/api/cellar"));
  const group = currentGroup();
  const shelf = group ? collect(await fresh(`/api/groups/${group.id}/shelf`)) : { boxes: [], inserts: [] };
  const boxIds = [...new Set([...cellar.boxes, ...shelf.boxes])].slice(0, MAX_BOXES);
  const inserts = [...cellar.inserts, ...shelf.inserts];
  await pool(boxIds, async (id) => {
    const { box } = await api("GET", `/api/boxes/${id}`);
    inserts.push(...((box && box.inserts) || []));
  });
  await pool(thumbPaths(inserts), (path) => fetchBlob(path));
  const { labels } = await api("GET", "/api/offline/labels");
  await saveLabels(labels);
}

/** Marks the work as done: a meta key for the pages that read it and a window flag for tests. */
async function finish() {
  await put("meta", META_KEY, Date.now());
  window.__boxophilPrewarmed = true;
}

/** Starts the pre-warm at most once per 10 minutes, when online and signed in. Never throws. */
export async function prewarm() {
  if (running || !getToken() || isOffline()) return;
  const last = await get("meta", META_KEY);
  if (last && Date.now() - last < EVERY_MS) {
    window.__boxophilPrewarmed = true;
    return;
  }
  running = true;
  const start = () => warm().then(finish, () => {}).finally(() => { running = false; });
  // Wait a few seconds and then for an idle moment, so the screen and the first taps are never slowed.
  const idle = () => (window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 3000 }) : start());
  setTimeout(idle, START_DELAY_MS);
}
