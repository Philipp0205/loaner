import { HAS_PHOTO, VISIBLE } from "../access.js";
import { all, get, run, tx } from "../db.js";
import { HttpError, type Ctx } from "../types.js";
import { placementFor, placementProblem, toContents, type ContentEntry, type ContentRow, type InsertFacts, type Placement } from "./contents.js";
import { requireBox } from "./store.js";

/** The text-or-null id fields of a request body (boxId, insertId): absent or null is null, other non-text is a 400. */
export function idOrNull(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value === "") throw new HttpError(400, `${field} must be text or null`);
  return value;
}

/**
 * Checks the box and insert I want for an item and returns where it will sit. The box must be mine (404 else).
 * Pass selfId when the item already exists. Call inside a transaction.
 */
export function resolvePlacement(ctx: Ctx, userId: string, boxId: string | null, insertId: string | null, keepShelf: string | null, selfId?: string): Placement {
  const box = boxId === null ? null : requireBox(ctx, userId, boxId);
  const insert = insertId === null ? undefined : get<InsertFacts>(ctx.db, "SELECT id, owner_id, box_id, insert_id FROM items WHERE id = ?", insertId);
  const holds = selfId ? !!get(ctx.db, "SELECT 1 AS x FROM items WHERE insert_id = ?", selfId) : false;
  const problem = placementProblem({ ownerId: userId, boxId, insertId, insert, selfId, selfHoldsItems: holds });
  if (problem) throw new HttpError(problem.status, problem.message);
  return placementFor(box, insertId, keepShelf);
}

/** The items inside an insert that this viewer may see: all for the owner, lendable and shared ones for others. */
export function contentsOf(ctx: Ctx, insertId: string, viewerId: string): ContentEntry[] {
  const rows = all<ContentRow>(
    ctx.db,
    `SELECT i.id, i.name, ${HAS_PHOTO} AS has_photo, i.lendable, i.owner_id FROM items i
     WHERE i.insert_id = ? AND ${VISIBLE} ORDER BY i.created_at, i.id`,
    insertId, viewerId, viewerId,
  );
  return toContents(rows, viewerId);
}

/** Moves an insert's items along with it: same box and shelf (or loose when the insert has no box). */
export function cascadeMove(ctx: Ctx, insertId: string, place: Placement): void {
  run(ctx.db, "UPDATE items SET box_id = ?, shelf_id = ? WHERE insert_id = ?", place.box_id, place.shelf_id, insertId);
}

/**
 * Puts one of my items into one of my boxes, loose or inside one of the box's inserts (insertId), or takes it
 * out with a null box (insert_id is cleared too, and it stays on the shelf it is on). An insert that holds items
 * brings them along. Both must be mine, else 404. This, updateBox and deleteBox are the only writers of box_id.
 * With expectBoxId (a queued offline move), an item that sits somewhere else than expected and is not already
 * at the target is a 409: another phone moved it, so that change wins.
 */
export function putInBox(ctx: Ctx, userId: string, itemId: string, boxId: string | null, expectBoxId?: string | null, insertId: string | null = null): void {
  tx(ctx.db, () => {
    const current = get<{ box_id: string | null; shelf_id: string | null }>(ctx.db, "SELECT box_id, shelf_id FROM items WHERE id = ? AND owner_id = ?", itemId, userId);
    if (!current) throw new HttpError(404, "item not found");
    if (expectBoxId !== undefined && current.box_id !== expectBoxId && current.box_id !== boxId) {
      throw new HttpError(409, "changed on another phone");
    }
    const place = resolvePlacement(ctx, userId, boxId, insertId, current.shelf_id, itemId);
    run(ctx.db, "UPDATE items SET box_id = ?, shelf_id = ?, insert_id = ? WHERE id = ?", place.box_id, place.shelf_id, place.insert_id, itemId);
    cascadeMove(ctx, itemId, place);
  });
}
