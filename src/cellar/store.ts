import { newId } from "../code.js";
import { all, get, run, tx } from "../db.js";
import { HttpError, type Ctx } from "../types.js";

export type ShelfRow = { id: string; owner_id: string; name: string; position: number; created_at: number };

export const DEFAULT_SHELF = "My shelf";

/** A user's shelves in order. */
export function listShelves(ctx: Ctx, userId: string): ShelfRow[] {
  return all<ShelfRow>(ctx.db, "SELECT * FROM shelves WHERE owner_id = ? ORDER BY position, created_at, id", userId);
}

/** Makes sure the user has at least one shelf, creating "My shelf" if not. Returns the shelves. */
export function ensureShelf(ctx: Ctx, userId: string): ShelfRow[] {
  const shelves = listShelves(ctx, userId);
  if (shelves.length > 0) return shelves;
  run(ctx.db, "INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES (?, ?, ?, 0, ?)", newId(), userId, DEFAULT_SHELF, ctx.now());
  return listShelves(ctx, userId);
}

/** The shelf with this id if the user owns it, else a 404 (other people's shelves reveal nothing). */
export function requireShelf(ctx: Ctx, userId: string, shelfId: string): ShelfRow {
  const shelf = get<ShelfRow>(ctx.db, "SELECT * FROM shelves WHERE id = ? AND owner_id = ?", shelfId, userId);
  if (!shelf) throw new HttpError(404, "shelf not found");
  return shelf;
}

/** The shelf an item goes on: the chosen one (must be mine) or my first shelf. */
export function shelfForItem(ctx: Ctx, userId: string, chosen: unknown): string {
  if (chosen === undefined || chosen === null) return ensureShelf(ctx, userId)[0].id;
  if (typeof chosen !== "string") throw new HttpError(400, "shelfId must be text");
  return requireShelf(ctx, userId, chosen).id;
}

/** Adds a shelf at the end of the user's Cellar. */
export function createShelf(ctx: Ctx, userId: string, name: string): ShelfRow {
  const shelves = ensureShelf(ctx, userId);
  const id = newId();
  run(ctx.db, "INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES (?, ?, ?, ?, ?)", id, userId, name, shelves[shelves.length - 1].position + 1, ctx.now());
  return requireShelf(ctx, userId, id);
}

export function renameShelf(ctx: Ctx, userId: string, shelfId: string, name: string): ShelfRow {
  requireShelf(ctx, userId, shelfId);
  run(ctx.db, "UPDATE shelves SET name = ? WHERE id = ?", name, shelfId);
  return requireShelf(ctx, userId, shelfId);
}

/** Sets the order. The ids must be exactly the user's shelves, each once. */
export function reorderShelves(ctx: Ctx, userId: string, ids: string[]): void {
  const mine = ensureShelf(ctx, userId).map((shelf) => shelf.id);
  if (ids.length !== mine.length || !mine.every((id) => ids.includes(id))) throw new HttpError(400, "ids must be exactly your shelves");
  tx(ctx.db, () => ids.forEach((id, index) => run(ctx.db, "UPDATE shelves SET position = ? WHERE id = ?", index, id)));
}

/** Deletes a shelf only when it holds nothing and is not the last one. */
export function deleteShelf(ctx: Ctx, userId: string, shelfId: string): void {
  requireShelf(ctx, userId, shelfId);
  if (get(ctx.db, "SELECT 1 AS x FROM items WHERE shelf_id = ?", shelfId)) throw new HttpError(409, "move or remove the inserts first");
  if (get(ctx.db, "SELECT 1 AS x FROM boxes WHERE shelf_id = ?", shelfId)) throw new HttpError(409, "move or remove the boxes first");
  if (listShelves(ctx, userId).length <= 1) throw new HttpError(409, "you need at least one shelf");
  run(ctx.db, "DELETE FROM shelves WHERE id = ?", shelfId);
}
