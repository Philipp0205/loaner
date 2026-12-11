import type { DatabaseSync } from "node:sqlite";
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
    backfillExample(db);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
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
