// This phone's database: one IndexedDB from the app kit with the four stores Boxophil keeps.
const { AppKit } = window;

export const db = AppKit.offline.store("boxophil-offline", ["responses", "thumbs", "outbox", "meta"]);

export const get = (store, key) => db.get(store, key);
export const put = (store, key, value) => db.put(store, key, value);
export const del = (store, key) => db.del(store, key);

/** Every value of a store, in key order. */
export const all = async (store) => (await db.all(store)).map((row) => row.value);

/** Empties every store (a different person signed in, or signed out). */
export const clearAll = () => db.clear();
