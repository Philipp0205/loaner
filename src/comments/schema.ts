import type { DatabaseSync } from "node:sqlite";

/** A group thread on an item (not the 1:1 messages). Deleting the item or the author deletes the comment. */
const COMMENTS_TABLE = `
CREATE TABLE IF NOT EXISTS item_comments (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS item_comments_item ON item_comments(item_id, created_at);
`;

/** Creates the comments table. Safe to run on every start. */
export function migrateComments(db: DatabaseSync): void {
  db.exec(COMMENTS_TABLE);
}
