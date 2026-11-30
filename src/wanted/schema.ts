import type { DatabaseSync } from "node:sqlite";

/**
 * Wanted requests: "does anyone have ...?" asked inside one group. Not the borrow `requests` table,
 * because there is no item and the life cycle is different. closed_at is null while the request is open.
 */
const WANTED_SCHEMA = `
CREATE TABLE IF NOT EXISTS wanted_requests (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS wanted_requests_group ON wanted_requests(group_id, closed_at, created_at);

-- One "I have it" per person per request.
CREATE TABLE IF NOT EXISTS wanted_replies (
  request_id TEXT NOT NULL REFERENCES wanted_requests(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  UNIQUE (request_id, user_id)
);
`;

/** Creates the wanted tables and the nullable wanted_id on notifications. Safe to run on every start. */
export function migrateWanted(db: DatabaseSync): void {
  db.exec(WANTED_SCHEMA);
  const columns = db.prepare("PRAGMA table_info(notifications)").all() as unknown as { name: string }[];
  if (!columns.some((column) => column.name === "wanted_id")) db.exec("ALTER TABLE notifications ADD COLUMN wanted_id TEXT");
}
