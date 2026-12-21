import type { DatabaseSync } from "node:sqlite";

type Column = { name: string; notnull: number };

const COLUMNS = [
  "id", "item_id", "borrower_id", "from_date", "until_date", "message", "reply", "status", "auto_declined",
  "created_at", "decided_at", "handed_over_at", "returned_at", "reminded", "nudged_on", "manual_reminded_on",
];

const NEW_TABLE = `
CREATE TABLE requests_new (
  id TEXT PRIMARY KEY,
  item_id TEXT REFERENCES items(id) ON DELETE CASCADE,
  box_id TEXT REFERENCES boxes(id) ON DELETE CASCADE,
  parent_request_id TEXT REFERENCES requests(id) ON DELETE CASCADE,
  borrower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_date TEXT NOT NULL,
  until_date TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  reply TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  auto_declined INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  handed_over_at INTEGER,
  returned_at INTEGER,
  reminded INTEGER NOT NULL DEFAULT 0,
  nudged_on TEXT,
  manual_reminded_on TEXT,
  CHECK ((item_id IS NULL) <> (box_id IS NULL))
)`;

const INDEXES = `
CREATE INDEX IF NOT EXISTS requests_item ON requests(item_id, status);
CREATE INDEX IF NOT EXISTS requests_borrower ON requests(borrower_id);
CREATE INDEX IF NOT EXISTS requests_box ON requests(box_id, status);
CREATE INDEX IF NOT EXISTS requests_parent ON requests(parent_request_id);
`;

/** True when requests still has the old shape: item_id required, or box_id / parent_request_id missing. */
function needsRebuild(db: DatabaseSync): boolean {
  const columns = db.prepare("PRAGMA table_info(requests)").all() as unknown as Column[];
  const item = columns.find((column) => column.name === "item_id");
  const has = (name: string) => columns.some((column) => column.name === name);
  return !item || item.notnull === 1 || !has("box_id") || !has("parent_request_id");
}

/**
 * Makes requests able to hold whole-box loans: item_id becomes optional and box_id and parent_request_id are
 * added. SQLite cannot drop NOT NULL in place, so the table is rebuilt: every row is copied, the old table is
 * dropped and the new one renamed, in one transaction. Safe on every start: it does nothing once the shape is right.
 * Foreign keys are off during the swap (a no-op inside a transaction, so set before it), so dropping the old table
 * cannot cascade anywhere.
 */
export function migrateLoans(db: DatabaseSync): void {
  const columns = db.prepare("PRAGMA table_info(requests)").all() as unknown as Column[];
  if (!columns.some((column) => column.name === "manual_reminded_on")) {
    db.exec("ALTER TABLE requests ADD COLUMN manual_reminded_on TEXT");
  }
  if (!needsRebuild(db)) {
    db.exec(INDEXES);
    return;
  }
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec("DROP TABLE IF EXISTS requests_new");
      db.exec(NEW_TABLE);
      const list = COLUMNS.join(", ");
      db.exec(`INSERT INTO requests_new (${list}) SELECT ${list} FROM requests`);
      db.exec("DROP TABLE requests");
      db.exec("ALTER TABLE requests_new RENAME TO requests");
      db.exec(INDEXES);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}
