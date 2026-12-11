import { boxSharedWith } from "../boxes/store.js";
import { all } from "../db.js";
import type { Ctx } from "../types.js";

type Row = {
  id: string;
  borrower_id: string;
  borrower_name: string;
  from_date: string;
  until_date: string;
  handed_over_at: number;
  returned_at: number | null;
  box_id: string | null;
  box_name: string | null;
  box_owner_id: string | null;
  inserts: number;
};

/** One history line. `box` (item history, when shown) and `inserts` (box history) are added only where they apply. */
function entry(row: Row, extra: { box?: { id: string; name: string }; inserts?: number }) {
  return {
    requestId: row.id,
    borrower: { id: row.borrower_id, name: row.borrower_name },
    from: row.from_date,
    until: row.until_date,
    handedOverAt: row.handed_over_at,
    returnedAt: row.returned_at,
    ...extra,
  };
}

/**
 * Who had the item and when, newest handover first. Read from requests that were handed over, so declined
 * and merely approved requests stay out. There is no separate history table. A loan that went with a whole
 * box shows the box, but only to the owner and people the box is shown to, so a hidden box is never named.
 */
export function itemHistory(ctx: Ctx, itemId: string, viewerId: string) {
  return all<Row>(
    ctx.db,
    `SELECT r.id, r.borrower_id, u.name AS borrower_name, r.from_date, r.until_date, r.handed_over_at, r.returned_at,
            p.box_id AS box_id, bx.name AS box_name, bx.owner_id AS box_owner_id, 0 AS inserts
     FROM requests r JOIN users u ON u.id = r.borrower_id
     LEFT JOIN requests p ON p.id = r.parent_request_id
     LEFT JOIN boxes bx ON bx.id = p.box_id
     WHERE r.item_id = ? AND r.handed_over_at IS NOT NULL
     ORDER BY r.handed_over_at DESC, r.id`,
    itemId,
  ).map((row) => {
    const shown = row.box_id && row.box_name && (row.box_owner_id === viewerId || boxSharedWith(ctx, viewerId, row.box_id));
    return entry(row, shown ? { box: { id: row.box_id as string, name: row.box_name as string } } : {});
  });
}

/** The loan history of a box: its whole-box loans that were handed over, newest first, with how many inserts went. */
export function boxHistory(ctx: Ctx, boxId: string) {
  return all<Row>(
    ctx.db,
    `SELECT r.id, r.borrower_id, u.name AS borrower_name, r.from_date, r.until_date, r.handed_over_at, r.returned_at,
            NULL AS box_id, NULL AS box_name, NULL AS box_owner_id,
            (SELECT COUNT(*) FROM requests c WHERE c.parent_request_id = r.id AND c.handed_over_at IS NOT NULL) AS inserts
     FROM requests r JOIN users u ON u.id = r.borrower_id
     WHERE r.box_id = ? AND r.handed_over_at IS NOT NULL
     ORDER BY r.handed_over_at DESC, r.id`,
    boxId,
  ).map((row) => entry(row, { inserts: row.inserts }));
}
