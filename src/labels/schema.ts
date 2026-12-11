import type { DatabaseSync } from "node:sqlite";

const LABELS_SCHEMA = `
CREATE TABLE IF NOT EXISTS box_labels (
  token TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  box_id TEXT NOT NULL REFERENCES boxes(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS box_labels_code_active ON box_labels(code) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS box_labels_box ON box_labels(box_id);
`;

/**
 * Creates box_labels and its indexes. Safe to run on every start (IF NOT EXISTS) and it never touches other
 * tables, so no data can be lost. Runs after migrateBoxes because it references boxes.
 */
export function migrateLabels(db: DatabaseSync): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(LABELS_SCHEMA);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
