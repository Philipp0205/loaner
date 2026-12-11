import type { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { addPhoto } from "../photos/store.js";

const cache = new Map<string, Uint8Array>();

/** The bytes of one example photo, read from src/example/photos next to this module and cached. */
export function examplePhotoBytes(file: string): Uint8Array {
  let bytes = cache.get(file);
  if (!bytes) {
    bytes = fs.readFileSync(fileURLToPath(new URL(`./photos/${file}`, import.meta.url)));
    cache.set(file, bytes);
  }
  return bytes;
}

/** Stores an example photo on an item through the normal photo pipeline (row, bytes, thumbnail). Caller holds the transaction. */
export function addExamplePhoto(db: DatabaseSync, itemId: string, file: string, now: number): string {
  return addPhoto(db, itemId, examplePhotoBytes(file), "image/jpeg", now);
}
