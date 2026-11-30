import { all } from "../db.js";
import type { Ctx } from "../types.js";

type Row = { id: string; borrower_id: string; borrower_name: string; from_date: string; until_date: string; handed_over_at: number; returned_at: number | null };

/**
 * Who had the item and when, newest handover first. Read from requests that were handed over, so declined
 * and merely approved requests stay out. There is no separate history table.
 */
export function itemHistory(ctx: Ctx, itemId: string) {
  return all<Row>(
    ctx.db,
    `SELECT r.id, r.borrower_id, u.name AS borrower_name, r.from_date, r.until_date, r.handed_over_at, r.returned_at
     FROM requests r JOIN users u ON u.id = r.borrower_id WHERE r.item_id = ? AND r.handed_over_at IS NOT NULL
     ORDER BY r.handed_over_at DESC, r.id`,
    itemId,
  ).map((row) => ({
    requestId: row.id,
    borrower: { id: row.borrower_id, name: row.borrower_name },
    from: row.from_date,
    until: row.until_date,
    handedOverAt: row.handed_over_at,
    returnedAt: row.returned_at,
  }));
}
