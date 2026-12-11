import type { DatabaseSync } from "node:sqlite";
import { newId } from "../code.js";
import { EXAMPLE_BOX, EXAMPLE_INSERTS } from "./contents.js";
import { addExamplePhoto } from "./photos.js";

/** The user's first shelf id, creating "My shelf" if they have none. Plain SQL so it works at startup too. */
function firstShelf(db: DatabaseSync, userId: string, now: number): string {
  const row = db.prepare("SELECT id FROM shelves WHERE owner_id = ? ORDER BY position, created_at, id LIMIT 1").get(userId) as { id: string } | undefined;
  if (row) return row.id;
  const id = newId();
  db.prepare("INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES (?, ?, 'My shelf', 0, ?)").run(id, userId, now);
  return id;
}

/**
 * Adds the example box and its inserts to one group, owned by `ownerId`, on their first shelf. Lendable and shared
 * with the group. Inserts are marked announced so no item_new notice goes out. Does not open a transaction:
 * callers wrap it in one.
 */
export function seedExampleBox(db: DatabaseSync, groupId: string, ownerId: string, now: number): string {
  const shelfId = firstShelf(db, ownerId, now);
  const top = db.prepare("SELECT MAX(position) AS top FROM boxes WHERE owner_id = ? AND shelf_id = ?").get(ownerId, shelfId) as { top: number | null };
  const boxId = newId();
  db.prepare(
    "INSERT INTO boxes (id, owner_id, shelf_id, name, note, color, lendable, position, created_at, updated_at, is_example) VALUES (?, ?, ?, ?, '', ?, 1, ?, ?, ?, 1)",
  ).run(boxId, ownerId, shelfId, EXAMPLE_BOX.name, EXAMPLE_BOX.color, (top.top ?? -1) + 1, now, now);
  db.prepare("INSERT INTO box_groups (box_id, group_id) VALUES (?, ?)").run(boxId, groupId);
  const insertItem = db.prepare(
    "INSERT INTO items (id, owner_id, name, note, category, available, lendable, shelf_id, box_id, announced_at, created_at, updated_at, is_example, example_photo_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, 1, ?)",
  );
  const share = db.prepare("INSERT INTO item_groups (item_id, group_id) VALUES (?, ?)");
  // Created a millisecond apart and just before `now`, so the list keeps this order (newest first) and anything
  // the owner adds later sorts above them.
  EXAMPLE_INSERTS.forEach((insert, index) => {
    const id = newId();
    const at = now - 1 - index;
    insertItem.run(id, ownerId, insert.name, insert.note, EXAMPLE_BOX.category, shelfId, boxId, now, at, at, now);
    addExamplePhoto(db, id, insert.photo, now);
    share.run(id, groupId);
  });
  return boxId;
}
