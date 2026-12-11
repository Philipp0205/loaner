import type { DatabaseSync } from "node:sqlite";
import { CHAT_SQLITE_SCHEMA } from "../app-kit/index.ts";

/** One chat per group. The chat id is the group id. Deleting the group deletes its chat. */
const CHATS_TABLE = `
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  group_id TEXT NOT NULL UNIQUE REFERENCES groups(id) ON DELETE CASCADE
);
`;

/** The kit's other suggested tables, with every user_id tied to users, so a removed account takes its chat rows along. */
const KIT_TABLES = CHAT_SQLITE_SCHEMA.replaceAll("user_id TEXT NOT NULL,", "user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,");

/**
 * Creates the chat tables. Safe to run on every start. CREATE TABLE IF NOT EXISTS never alters a table that
 * exists, so a chats table made from the plain kit schema (no group_id) gets the column added here, the same
 * way db.ts adds item columns. SQLite cannot add a UNIQUE column, so that case gets a unique index instead.
 */
export function migrateChat(db: DatabaseSync): void {
  db.exec(CHATS_TABLE);
  db.exec(KIT_TABLES);
  const columns = db.prepare("PRAGMA table_info(chats)").all() as unknown as { name: string }[];
  if (!columns.some((column) => column.name === "group_id")) {
    db.exec("ALTER TABLE chats ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE CASCADE");
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS chats_group ON chats(group_id)");
  migrateRoom(db);
}

/** Adds the nullable group_id on notifications (a chat mention opens its group's chat). Idempotent. */
export function migrateChatNotes(db: DatabaseSync): void {
  const columns = db.prepare("PRAGMA table_info(notifications)").all() as unknown as { name: string }[];
  if (!columns.some((column) => column.name === "group_id")) db.exec("ALTER TABLE notifications ADD COLUMN group_id TEXT");
}

/** One reaction: a person put one emoji on one message. A second tap by the same person removes the row. */
const REACTIONS_TABLE = `
CREATE TABLE IF NOT EXISTS chat_reactions (
  message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
`;

/** The columns a message gets for replies, edits and deletes. All nullable, so old rows stay as they are. */
const ROOM_COLUMNS: [string, string][] = [
  ["reply_to", "TEXT"],
  ["edited_at", "INTEGER"],
  ["deleted_at", "INTEGER"],
];

/**
 * The chat room additions: the reactions table and the reply, edited and deleted columns on the kit's
 * messages table. Idempotent: a column that is there is skipped, nothing is dropped or rewritten.
 * The changes run in one transaction so a crash halfway leaves the old shape or the new one.
 */
function migrateRoom(db: DatabaseSync): void {
  const columns = (db.prepare("PRAGMA table_info(chat_messages)").all() as unknown as { name: string }[]).map((c) => c.name);
  const missing = ROOM_COLUMNS.filter(([name]) => !columns.includes(name));
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [name, type] of missing) db.exec(`ALTER TABLE chat_messages ADD COLUMN ${name} ${type}`);
    db.exec(REACTIONS_TABLE);
    db.exec("CREATE INDEX IF NOT EXISTS chat_reactions_message ON chat_reactions(message_id)");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
