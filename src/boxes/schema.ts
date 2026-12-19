import type { DatabaseSync } from "node:sqlite";

const BOXES_SCHEMA = `
CREATE TABLE IF NOT EXISTS boxes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shelf_id TEXT NOT NULL REFERENCES shelves(id),
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'gray',
  lendable INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS boxes_owner_shelf ON boxes(owner_id, shelf_id, position);
CREATE TABLE IF NOT EXISTS box_groups (
  box_id TEXT NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  PRIMARY KEY (box_id, group_id)
);
`;

/**
 * Creates boxes and box_groups and adds items.box_id. Safe to run on every start: tables use IF NOT EXISTS
 * and the column is only added when missing. Existing items stay as they are, so they are loose (box_id null).
 */
export function migrateBoxes(db: DatabaseSync): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(BOXES_SCHEMA);
    const columns = (db.prepare("PRAGMA table_info(items)").all() as unknown as { name: string }[]).map((column) => column.name);
    if (!columns.includes("box_id")) db.exec("ALTER TABLE items ADD COLUMN box_id TEXT REFERENCES boxes(id) ON DELETE SET NULL");
    if (!columns.includes("insert_id")) db.exec("ALTER TABLE items ADD COLUMN insert_id TEXT REFERENCES items(id) ON DELETE SET NULL");
    const boxColumns = (db.prepare("PRAGMA table_info(boxes)").all() as unknown as { name: string }[]).map((column) => column.name);
    if (!boxColumns.includes("size")) db.exec("ALTER TABLE boxes ADD COLUMN size TEXT");
    if (!boxColumns.includes("transparent")) db.exec("ALTER TABLE boxes ADD COLUMN transparent INTEGER");
    if (!boxColumns.includes("emoji")) db.exec("ALTER TABLE boxes ADD COLUMN emoji TEXT");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
