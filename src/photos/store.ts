import type { DatabaseSync } from "node:sqlite";
import { newId } from "../code.js";
import { all, get, run } from "../db.js";
import { HttpError } from "../types.js";
import { MAX_PHOTOS } from "./image.js";
import { makeThumb } from "./thumb.js";

/** One photo row with its stored thumbnail, if any. */
type PhotoRow = {
  photo: Uint8Array;
  photo_type: string; id: string; thumb: Uint8Array | null; thumb_type: string | null };

/** The photo, or its thumbnail when asked. A missing thumbnail is made now and stored; on failure the full photo is served. */
export function photoVariant(db: DatabaseSync, itemId: string, id: string, wantThumb: boolean): { bytes: Uint8Array; type: string } | undefined {
  const row = get<PhotoRow>(db, "SELECT id, photo, photo_type, thumb, thumb_type FROM item_photos WHERE item_id = ? AND id = ?", itemId, id);
  if (!row) return undefined;
  const full = { bytes: row.photo, type: row.photo_type };
  if (!wantThumb) return full;
  if (row.thumb) return { bytes: row.thumb, type: row.thumb_type ?? "image/jpeg" };
  const made = makeThumb(row.photo, row.photo_type);
  if (!made) return full;
  try {
    run(db, "UPDATE item_photos SET thumb = ?, thumb_type = 'image/jpeg' WHERE id = ?", made, id);
  } catch {
    // Storing is only a cache; the thumbnail is still good for this reply.
  }
  return { bytes: made, type: "image/jpeg" };
}

/** The id of the first photo of an item, or undefined. */
export function firstPhotoId(db: DatabaseSync, itemId: string): string | undefined {
  return photoIds(db, itemId)[0];
}

/** The photo ids of one item, in the order they are shown. */
export function photoIds(db: DatabaseSync, itemId: string): string[] {
  return all<{ id: string }>(db, "SELECT id FROM item_photos WHERE item_id = ? ORDER BY position, created_at, id", itemId).map((row) => row.id);
}


/** Adds a photo at the end. 409 once the item has the maximum. Caller runs this inside a transaction. */
export function addPhoto(db: DatabaseSync, itemId: string, bytes: Uint8Array, type: string, now: number): string {
  const count = get<{ n: number }>(db, "SELECT COUNT(*) AS n FROM item_photos WHERE item_id = ?", itemId)?.n ?? 0;
  if (count >= MAX_PHOTOS) throw new HttpError(409, `an item can have at most ${MAX_PHOTOS} photos`);
  const next = get<{ p: number | null }>(db, "SELECT MAX(position) AS p FROM item_photos WHERE item_id = ?", itemId)?.p ?? -1;
  const id = newId();
  const thumb = makeThumb(bytes, type);
  run(
    db,
    "INSERT INTO item_photos (id, item_id, position, photo, photo_type, thumb, thumb_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id, itemId, next + 1, bytes, type, thumb, thumb ? "image/jpeg" : null, now,
  );
  return id;
}

/** Swaps the bytes of the first photo, or adds one when the item has none. */
export function replaceFirst(db: DatabaseSync, itemId: string, bytes: Uint8Array, type: string, now: number): void {
  const [id] = photoIds(db, itemId);
  if (!id) addPhoto(db, itemId, bytes, type, now);
  else {
    const thumb = makeThumb(bytes, type);
    run(db, "UPDATE item_photos SET photo = ?, photo_type = ?, thumb = ?, thumb_type = ? WHERE id = ?", bytes, type, thumb, thumb ? "image/jpeg" : null, id);
  }
}

/** Removes one photo. Returns false when the item had no such photo. */
export function removePhoto(db: DatabaseSync, itemId: string, id: string): boolean {
  return run(db, "DELETE FROM item_photos WHERE item_id = ? AND id = ?", itemId, id) > 0;
}
