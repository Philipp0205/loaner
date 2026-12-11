import { isMember } from "../access.js";
import { newId } from "../code.js";
import { all, get, run, tx } from "../db.js";
import { shelfForItem } from "../cellar/store.js";
import { HttpError, type Ctx } from "../types.js";
import { stringArray } from "../validate.js";

export type BoxRow = {
  id: string;
  owner_id: string;
  shelf_id: string;
  name: string;
  note: string;
  color: string;
  lendable: number;
  position: number;
  created_at: number;
  updated_at: number;
  is_example: number;
};

/** The usual Eurobox colors. The palettes that draw them live in public/boxes/pure.js. */
export const BOX_COLORS = ["gray", "blue", "red", "green", "yellow", "black", "natural"];

/** The color in a request body: one of the seven, else a 400. */
export function colorValue(value: unknown): string {
  if (typeof value !== "string" || !BOX_COLORS.includes(value)) throw new HttpError(400, `color must be one of ${BOX_COLORS.join(", ")}`);
  return value;
}

/** The box with this id if the user owns it, else a 404 (other people's boxes reveal nothing). */
export function requireBox(ctx: Ctx, userId: string, boxId: string): BoxRow {
  const box = get<BoxRow>(ctx.db, "SELECT * FROM boxes WHERE id = ? AND owner_id = ?", boxId, userId);
  if (!box) throw new HttpError(404, "box not found");
  return box;
}

/** A box by id with no owner check. Callers must check visibility themselves. */
export function boxById(ctx: Ctx, boxId: string): BoxRow | undefined {
  return get<BoxRow>(ctx.db, "SELECT * FROM boxes WHERE id = ?", boxId);
}

/** My boxes on one shelf, or all of them, in order. */
export function listBoxes(ctx: Ctx, userId: string): BoxRow[] {
  return all<BoxRow>(ctx.db, "SELECT * FROM boxes WHERE owner_id = ? ORDER BY position, created_at, id", userId);
}

/** The group ids a box is shared with (all of them, for the owner). */
export function boxGroupIds(ctx: Ctx, boxId: string, viewerId: string, ownerId: string): string[] {
  const rows = all<{ group_id: string }>(
    ctx.db,
    viewerId === ownerId
      ? "SELECT group_id FROM box_groups WHERE box_id = ?"
      : "SELECT bg.group_id FROM box_groups bg JOIN memberships m ON m.group_id = bg.group_id AND m.user_id = ? WHERE bg.box_id = ?",
    ...(viewerId === ownerId ? [boxId] : [viewerId, boxId]),
  );
  return rows.map((row) => row.group_id);
}

/** True when the box is lendable and shared with a group the viewer is in. The owner needs no such check. */
export function boxSharedWith(ctx: Ctx, viewerId: string, boxId: string): boolean {
  return !!get(
    ctx.db,
    `SELECT 1 AS x FROM boxes b JOIN box_groups bg ON bg.box_id = b.id JOIN memberships m ON m.group_id = bg.group_id AND m.user_id = ?
     WHERE b.id = ? AND b.lendable = 1`,
    viewerId,
    boxId,
  );
}

/** The boxes a group member sees in one group: lendable and listed for that group. */
export function groupBoxes(ctx: Ctx, groupId: string): BoxRow[] {
  return all<BoxRow>(
    ctx.db,
    `SELECT b.* FROM boxes b JOIN box_groups bg ON bg.box_id = b.id AND bg.group_id = ?
     WHERE b.lendable = 1 ORDER BY b.created_at DESC, b.id`,
    groupId,
  );
}

/** Validates the chosen groups: all must be groups the owner is in. */
export function ownerGroupIds(ctx: Ctx, userId: string, value: unknown): string[] {
  const ids = stringArray(value, "groupIds", 50);
  for (const id of ids) if (!isMember(ctx, userId, id)) throw new HttpError(400, "you can only share with groups you are in");
  return ids;
}

function setBoxGroups(ctx: Ctx, boxId: string, groupIds: string[]): void {
  run(ctx.db, "DELETE FROM box_groups WHERE box_id = ?", boxId);
  for (const groupId of groupIds) run(ctx.db, "INSERT INTO box_groups (box_id, group_id) VALUES (?, ?)", boxId, groupId);
}

function nextPosition(ctx: Ctx, userId: string, shelfId: string): number {
  const row = get<{ top: number | null }>(ctx.db, "SELECT MAX(position) AS top FROM boxes WHERE owner_id = ? AND shelf_id = ?", userId, shelfId);
  return (row?.top ?? -1) + 1;
}

export type NewBox = { name: string; note?: string; color: string; lendable: boolean; groupIds: string[]; shelfId: unknown };

/** Adds a private (unless asked otherwise) box at the end of a shelf. One transaction. */
export function createBox(ctx: Ctx, userId: string, input: NewBox): BoxRow {
  if (input.lendable && input.groupIds.length === 0) throw new HttpError(400, "choose at least one group");
  return tx(ctx.db, () => {
    const shelfId = shelfForItem(ctx, userId, input.shelfId);
    const id = newId();
    const now = ctx.now();
    run(
      ctx.db,
      "INSERT INTO boxes (id, owner_id, shelf_id, name, note, color, lendable, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, userId, shelfId, input.name, input.note ?? "", input.color, input.lendable ? 1 : 0, nextPosition(ctx, userId, shelfId), now, now,
    );
    setBoxGroups(ctx, id, input.groupIds);
    return requireBox(ctx, userId, id);
  });
}

export type BoxChanges = { name?: string; note?: string; color?: string; lendable?: boolean; groupIds?: string[]; shelfId?: unknown };

/**
 * Applies the changes in one transaction. Moving to another shelf moves the box's inserts too, so an insert
 * in a box always sits on its box's shelf.
 */
export function updateBox(ctx: Ctx, userId: string, boxId: string, changes: BoxChanges): BoxRow {
  return tx(ctx.db, () => {
    const box = requireBox(ctx, userId, boxId);
    const lendable = changes.lendable ?? !!box.lendable;
    const groups = changes.groupIds ?? all<{ group_id: string }>(ctx.db, "SELECT group_id FROM box_groups WHERE box_id = ?", box.id).map((row) => row.group_id);
    if (lendable && groups.length === 0) throw new HttpError(400, "choose at least one group");
    const shelfId = "shelfId" in changes ? shelfForItem(ctx, userId, changes.shelfId) : box.shelf_id;
    const position = shelfId === box.shelf_id ? box.position : nextPosition(ctx, userId, shelfId);
    run(
      ctx.db,
      "UPDATE boxes SET name = ?, note = ?, color = ?, lendable = ?, shelf_id = ?, position = ?, updated_at = ? WHERE id = ?",
      changes.name ?? box.name, changes.note ?? box.note, changes.color ?? box.color, lendable ? 1 : 0, shelfId, position, ctx.now(), box.id,
    );
    if (shelfId !== box.shelf_id) run(ctx.db, "UPDATE items SET shelf_id = ? WHERE box_id = ?", shelfId, box.id);
    if (changes.groupIds) setBoxGroups(ctx, box.id, changes.groupIds);
    return requireBox(ctx, userId, box.id);
  });
}

/**
 * Deletes the box. Its inserts become loose on its shelf, except for an example box: its example inserts that are
 * still inside go with it. Other inserts are never deleted.
 */
export function deleteBox(ctx: Ctx, userId: string, boxId: string): void {
  tx(ctx.db, () => {
    const box = requireBox(ctx, userId, boxId);
    if (get(ctx.db, "SELECT 1 AS x FROM requests WHERE box_id = ? AND status IN ('pending', 'approved', 'lent')", box.id)) {
      throw new HttpError(409, "close the open requests first");
    }
    if (box.is_example) {
      if (get(ctx.db, "SELECT 1 AS x FROM requests r JOIN items i ON i.id = r.item_id WHERE i.box_id = ? AND i.is_example = 1 AND r.status IN ('pending', 'approved', 'lent')", box.id)) {
        throw new HttpError(409, "close the open requests first");
      }
      run(ctx.db, "DELETE FROM items WHERE box_id = ? AND is_example = 1", box.id);
    }
    run(ctx.db, "UPDATE items SET box_id = NULL, shelf_id = ? WHERE box_id = ?", box.shelf_id, box.id);
    run(ctx.db, "DELETE FROM boxes WHERE id = ?", box.id);
  });
}

/**
 * Puts one of my inserts into one of my boxes (it takes the box's shelf), or takes it out with null (it stays
 * loose on the shelf it is on). Both must be mine, else 404. This and updateBox are the only writers of box_id.
 * With expectBoxId (a queued offline move), an item that sits somewhere else than expected and is not already
 * at the target is a 409: another phone moved it, so that change wins.
 */
export function putInBox(ctx: Ctx, userId: string, itemId: string, boxId: string | null, expectBoxId?: string | null): void {
  tx(ctx.db, () => {
    const current = get<{ box_id: string | null }>(ctx.db, "SELECT box_id FROM items WHERE id = ? AND owner_id = ?", itemId, userId);
    if (!current) throw new HttpError(404, "item not found");
    if (expectBoxId !== undefined && current.box_id !== expectBoxId && current.box_id !== boxId) {
      throw new HttpError(409, "changed on another phone");
    }
    if (boxId === null) {
      run(ctx.db, "UPDATE items SET box_id = NULL WHERE id = ?", itemId);
      return;
    }
    const box = requireBox(ctx, userId, boxId);
    run(ctx.db, "UPDATE items SET box_id = ?, shelf_id = ? WHERE id = ?", box.id, box.shelf_id, itemId);
  });
}
