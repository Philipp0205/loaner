/** Pure rules for items that sit inside an insert of a box. No database here, so they are easy to test. */

export type Placement = { box_id: string | null; shelf_id: string | null; insert_id: string | null };

/** The facts about the chosen insert that the placement rules need. */
export type InsertFacts = { id: string; owner_id: string; box_id: string | null; insert_id: string | null };

export type PlacementProblem = { status: number; message: string };

export type PlacementInput = {
  ownerId: string;
  boxId: string | null;
  insertId: string | null;
  /** The chosen insert as found in the database, or undefined when there is none with that id. */
  insert: InsertFacts | undefined;
  /** The item being placed, when it already exists. */
  selfId?: string;
  /** True when the item being placed holds items of its own. */
  selfHoldsItems?: boolean;
};

/**
 * The first rule the placement breaks, or null when it is fine. One level only: an insert must be in the same
 * box, must be mine, and must not itself sit inside an insert. An item that holds items cannot go inside one.
 */
export function placementProblem(input: PlacementInput): PlacementProblem | null {
  const { insertId, boxId, insert } = input;
  if (insertId === null) return null;
  if (boxId === null) return { status: 400, message: "insertId needs boxId" };
  if (insertId === input.selfId) return { status: 400, message: "an item cannot be put inside itself" };
  if (!insert || insert.owner_id !== input.ownerId) return { status: 404, message: "insert not found" };
  if (insert.box_id !== boxId) return { status: 400, message: "the insert must be in that box" };
  if (insert.insert_id !== null) return { status: 400, message: "that item is inside an insert, so it cannot hold items" };
  if (input.selfHoldsItems) return { status: 400, message: "an insert that holds items cannot go inside another insert" };
  return null;
}

/** Where an item ends up: inside an insert it takes the insert's box and shelf, in a box the box's shelf, else loose. */
export function placementFor(box: { id: string; shelf_id: string } | null, insertId: string | null, keepShelf: string | null): Placement {
  if (!box) return { box_id: null, shelf_id: keepShelf, insert_id: null };
  return { box_id: box.id, shelf_id: box.shelf_id, insert_id: insertId };
}

/** True for a top-level item: loose or directly in a box. Items inside an insert show only through it. */
export function isTopLevel(row: { insert_id: string | null }): boolean {
  return row.insert_id === null;
}

export type ContentRow = { id: string; name: string; has_photo: number; lendable: number; owner_id: string };
export type ContentEntry = { id: string; name: string; hasPhoto: boolean; lendable: boolean; mine: boolean };

/** The short list shown for an insert: id, name, photo flag, lendable flag and whether it is mine. */
export function toContents(rows: ContentRow[], viewerId: string): ContentEntry[] {
  return rows.map((row) => ({ id: row.id, name: row.name, hasPhoto: !!row.has_photo, lendable: !!row.lendable, mine: row.owner_id === viewerId }));
}
