import type { DatabaseSync } from "node:sqlite";
import { newId } from "../code.js";

const SHELVES_SCHEMA = `
CREATE TABLE IF NOT EXISTS shelves (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS shelves_owner ON shelves(owner_id, position);
`;

function columnNames(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[]).map((column) => column.name);
}

/** Gives every owner of shelf-less items a "My shelf" and puts those items on their first shelf. */
function placeLooseItems(db: DatabaseSync): void {
  const owners = db
    .prepare("SELECT DISTINCT owner_id FROM items WHERE shelf_id IS NULL AND owner_id IN (SELECT id FROM users) AND owner_id NOT IN (SELECT owner_id FROM shelves)")
    .all() as unknown as { owner_id: string }[];
  const insert = db.prepare("INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES (?, ?, 'My shelf', 0, ?)");
  for (const { owner_id } of owners) insert.run(newId(), owner_id, Date.now());
  db.exec(`UPDATE items SET shelf_id = (
    SELECT s.id FROM shelves s WHERE s.owner_id = items.owner_id ORDER BY s.position, s.created_at, s.id LIMIT 1
  ) WHERE shelf_id IS NULL`);
}

/**
 * Creates shelves and adds items.shelf_id, items.lendable and items.announced_at. Safe to run on every start.
 * Existing items become lendable (they were all visible in groups) and count as announced. The lendable
 * backfill only runs when the column is added, so later starts never flip new private items.
 */
export function migrateCellar(db: DatabaseSync): void {
  db.exec(SHELVES_SCHEMA);
  db.exec("BEGIN IMMEDIATE");
  try {
    const columns = columnNames(db, "items");
    if (!columns.includes("lendable")) {
      db.exec("ALTER TABLE items ADD COLUMN lendable INTEGER NOT NULL DEFAULT 0");
      db.exec("UPDATE items SET lendable = 1");
    }
    if (!columns.includes("announced_at")) {
      db.exec("ALTER TABLE items ADD COLUMN announced_at INTEGER");
      db.exec("UPDATE items SET announced_at = created_at");
    }
    if (!columns.includes("shelf_id")) db.exec("ALTER TABLE items ADD COLUMN shelf_id TEXT REFERENCES shelves(id)");
    placeLooseItems(db);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
