import type { DatabaseSync } from "node:sqlite";
import { EXAMPLE_INSERTS } from "./contents.js";
import { addExamplePhoto } from "./photos.js";
import { seedExampleBox } from "./seed.js";

function columnNames(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[]).map((column) => column.name);
}

/** Who gets the box: the creator if still a member, else the earliest current member, else nobody. */
function ownerFor(db: DatabaseSync, groupId: string, createdBy: string): string | null {
  const creator = db.prepare("SELECT 1 AS x FROM memberships WHERE group_id = ? AND user_id = ?").get(groupId, createdBy);
  if (creator) return createdBy;
  const first = db.prepare("SELECT user_id FROM memberships WHERE group_id = ? ORDER BY joined_at, rowid LIMIT 1").get(groupId) as { user_id: string } | undefined;
  return first?.user_id ?? null;
}

/**
 * Adds is_example to boxes and items and groups.example_seeded_at, then gives every group not yet processed its
 * example box and marks it processed (skipped groups too). One transaction. Safe to run on every start: a group
 * is only ever processed once, so a deleted example never comes back. Run after migrateBoxes and migrateLabels.
 */
export function migrateExample(db: DatabaseSync): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!columnNames(db, "boxes").includes("is_example")) db.exec("ALTER TABLE boxes ADD COLUMN is_example INTEGER NOT NULL DEFAULT 0");
    if (!columnNames(db, "items").includes("is_example")) db.exec("ALTER TABLE items ADD COLUMN is_example INTEGER NOT NULL DEFAULT 0");
    if (!columnNames(db, "groups").includes("example_seeded_at")) db.exec("ALTER TABLE groups ADD COLUMN example_seeded_at INTEGER");
    if (!columnNames(db, "items").includes("example_photo_at")) db.exec("ALTER TABLE items ADD COLUMN example_photo_at INTEGER");
    backfillExample(db);
    backfillExamplePhotos(db, Date.now());
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Gives the demo photos to example inserts seeded before photos existed. Picks only is_example items in an
 * is_example box, not yet marked (example_photo_at IS NULL), named like one of the example inserts. Each gets its
 * photo unless it already has one (the owner's own stays untouched), and is marked either way. The marker is set
 * once, so a photo the owner removes later never comes back and a second run changes nothing.
 */
function backfillExamplePhotos(db: DatabaseSync, now: number): void {
  const rows = db.prepare(
    "SELECT i.id, i.name, (SELECT COUNT(*) FROM item_photos p WHERE p.item_id = i.id) AS photos FROM items i JOIN boxes b ON b.id = i.box_id WHERE i.is_example = 1 AND b.is_example = 1 AND i.example_photo_at IS NULL",
  ).all() as unknown as { id: string; name: string; photos: number }[];
  const mark = db.prepare("UPDATE items SET example_photo_at = ? WHERE id = ?");
  for (const row of rows) {
    const insert = EXAMPLE_INSERTS.find((candidate) => candidate.name === row.name);
    if (!insert) continue;
    if (row.photos === 0) addExamplePhoto(db, row.id, insert.photo, now);
    mark.run(now, row.id);
  }
}

function backfillExample(db: DatabaseSync): void {
  const groups = db.prepare("SELECT id, created_by FROM groups WHERE example_seeded_at IS NULL ORDER BY created_at, id").all() as unknown as { id: string; created_by: string }[];
  const mark = db.prepare("UPDATE groups SET example_seeded_at = ? WHERE id = ?");
  for (const group of groups) {
    const now = Date.now();
    const owner = ownerFor(db, group.id, group.created_by);
    if (owner) seedExampleBox(db, group.id, owner, now);
    mark.run(now, group.id);
  }
}
