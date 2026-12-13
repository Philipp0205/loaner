import { VISIBLE } from "../access.js";
import { newId } from "../code.js";
import { all, get, run } from "../db.js";
import { addDays, isoDate } from "../time.js";
import { HttpError, type Ctx } from "../types.js";
import { date, longText } from "../validate.js";

const MAX_DAYS = 365;

export type LoanDates = { from: string; until: string; message: string };

/**
 * Reads and checks from, until and message of a request body. Item requests and box requests share it, so
 * both refuse the same dates: nothing in the past, until not before from, at most a year.
 */
export function loanDates(ctx: Ctx, body: Record<string, unknown>): LoanDates {
  const from = date(body.from, "from");
  const until = date(body.until, "until");
  const message = longText(body.message, "message", 280);
  const today = isoDate(ctx.now(), ctx.config.tz);
  if (from < today) throw new HttpError(400, "from cannot be in the past");
  if (until < from) throw new HttpError(400, "until cannot be before from");
  if (until > addDays(from, MAX_DAYS)) throw new HttpError(400, "a request can cover at most a year");
  return { from, until, message };
}

export type InsertRef = { id: string; name: string };

/**
 * The inserts a whole-box loan takes along for these dates: the box's inserts the borrower may see (lendable
 * and shared with them) that have no approved or lent request sharing a day. Everything else stays behind.
 */
export function includedInserts(ctx: Ctx, boxId: string, borrowerId: string, from: string, until: string): InsertRef[] {
  return all<InsertRef>(
    ctx.db,
    `SELECT i.id, i.name FROM items i
     WHERE i.box_id = ? AND i.insert_id IS NULL AND ${VISIBLE} AND i.lendable = 1
       AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.item_id = i.id AND r.status IN ('approved', 'lent') AND r.from_date <= ? AND r.until_date >= ?)
     ORDER BY i.created_at, i.id`,
    boxId, borrowerId, borrowerId, until, from,
  );
}

/** The visible inserts of a box that are not in the included list, by name. They stay behind. */
export function leftBehind(ctx: Ctx, boxId: string, borrowerId: string, included: InsertRef[]): string[] {
  const rows = all<InsertRef>(ctx.db, `SELECT i.id, i.name FROM items i WHERE i.box_id = ? AND i.insert_id IS NULL AND ${VISIBLE} AND i.lendable = 1 ORDER BY i.created_at, i.id`, boxId, borrowerId, borrowerId);
  const taken = new Set(included.map((insert) => insert.id));
  return rows.filter((row) => !taken.has(row.id)).map((row) => row.name);
}

/**
 * Writes the parent row and one child row per included insert. The children copy the borrower, dates and
 * message. Call inside a transaction. Returns the parent id.
 */
export function insertBoxLoan(ctx: Ctx, boxId: string, borrowerId: string, dates: LoanDates, inserts: InsertRef[]): string {
  const parentId = newId();
  const now = ctx.now();
  run(
    ctx.db,
    "INSERT INTO requests (id, box_id, borrower_id, from_date, until_date, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)",
    parentId, boxId, borrowerId, dates.from, dates.until, dates.message, now,
  );
  for (const insert of inserts) {
    run(
      ctx.db,
      "INSERT INTO requests (id, item_id, parent_request_id, borrower_id, from_date, until_date, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
      newId(), insert.id, parentId, borrowerId, dates.from, dates.until, dates.message, now,
    );
  }
  return parentId;
}

/** True when this borrower already has a pending box request for the box that shares a day with the dates. */
export function hasTwinBoxRequest(ctx: Ctx, boxId: string, borrowerId: string, from: string, until: string): boolean {
  return !!get(
    ctx.db,
    "SELECT 1 AS x FROM requests WHERE box_id = ? AND borrower_id = ? AND status = 'pending' AND from_date <= ? AND until_date >= ?",
    boxId, borrowerId, until, from,
  );
}

export type ChildRow = { id: string; item_id: string; item_name: string; status: string };

/** The child rows of a parent in the given statuses, with the name of their insert. */
export function childrenOf(ctx: Ctx, parentId: string, statuses: string[]): ChildRow[] {
  const marks = statuses.map(() => "?").join(", ");
  return all<ChildRow>(
    ctx.db,
    `SELECT r.id, r.item_id, i.name AS item_name, r.status FROM requests r JOIN items i ON i.id = r.item_id
     WHERE r.parent_request_id = ? AND r.status IN (${marks}) ORDER BY r.created_at, r.id`,
    parentId, ...statuses,
  );
}

/**
 * Applies one UPDATE to every child of a parent that is in one of the given statuses. This is how a parent's
 * status change reaches its children inside the same transaction. `set` is a fixed SQL fragment from the caller.
 */
export function updateChildren(ctx: Ctx, parentId: string, statuses: string[], set: string, ...params: (string | number)[]): void {
  const marks = statuses.map(() => "?").join(", ");
  run(ctx.db, `UPDATE requests SET ${set} WHERE parent_request_id = ? AND status IN (${marks})`, ...params, parentId, ...statuses);
}

/** True when one of the given inserts is out on a lent request other than the ones in `exceptParent`. */
export function anyLentElsewhere(ctx: Ctx, parentId: string, itemIds: string[]): boolean {
  for (const itemId of itemIds) {
    if (get(ctx.db, "SELECT 1 AS x FROM requests WHERE item_id = ? AND status = 'lent' AND COALESCE(parent_request_id, '') <> ?", itemId, parentId)) return true;
  }
  return false;
}
