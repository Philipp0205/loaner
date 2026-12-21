import { ITEM_SELECT, isMember, requireOwnedItem, requireVisibleItem, requireMember, visibleItem, type ItemRow } from "./access.js";
import { newId } from "./code.js";
import { contentsOf, idOrNull, resolvePlacement } from "./boxes/placement.js";
import { boxSharedWith } from "./boxes/store.js";
import { shelfForItem } from "./cellar/store.js";
import { all, get, run, tx } from "./db.js";
import { itemHistory } from "./history/store.js";
import { addNote, flush, type PendingPush } from "./notify.js";
import { photoIds } from "./photos/store.js";
import { threadUnread } from "./routes-messages.js";
import { HttpError, Reply, jsonBody, me, type Ctx, type Route } from "./types.js";
import { centsToAmount, categoryValue, longText, resolveDonation, stringArray, text } from "./validate.js";
import { isoDate } from "./time.js";

type RequestRow = { id: string; item_request_id: string; borrower_id: string; borrower_name: string; from_date: string; until_date: string; handed_over_at: number | null; returned_at: number | null; status: string };

/** The open lend, if any: the request that is currently out. */
function lentRequest(ctx: Ctx, itemId: string): RequestRow | undefined {
  return get<RequestRow>(
    ctx.db,
    `SELECT COALESCE(r.parent_request_id, r.id) AS id, r.id AS item_request_id, r.borrower_id, u.name AS borrower_name, r.from_date, r.until_date, r.handed_over_at, r.returned_at, r.status
     FROM requests r JOIN users u ON u.id = r.borrower_id WHERE r.item_id = ? AND r.status = 'lent'`,
    itemId,
  );
}

function itemGroupIds(ctx: Ctx, itemId: string, viewerId: string, ownerId: string): string[] {
  // The owner sees every group it is shared with. Others only see the groups they are in too.
  const rows = all<{ group_id: string }>(
    ctx.db,
    viewerId === ownerId
      ? "SELECT group_id FROM item_groups WHERE item_id = ?"
      : "SELECT ig.group_id FROM item_groups ig JOIN memberships m ON m.group_id = ig.group_id AND m.user_id = ? WHERE ig.item_id = ?",
    ...(viewerId === ownerId ? [itemId] : [viewerId, itemId]),
  );
  return rows.map((row) => row.group_id);
}

/** What the API shows about one item to one viewer. */
export function itemView(ctx: Ctx, item: ItemRow, viewerId: string) {
  const lent = lentRequest(ctx, item.id);
  const today = isoDate(ctx.now(), ctx.config.tz);
  const status = lent ? "lent" : item.available ? "available" : "paused";
  return {
    id: item.id,
    name: item.name,
    note: item.note,
    category: item.category,
    owner: { id: item.owner_id, name: item.owner_name },
    mine: item.owner_id === viewerId,
    available: !!item.available,
    status,
    lent: lent ? { to: { id: lent.borrower_id, name: lent.borrower_name }, until: lent.until_date, late: lent.until_date < today, requestId: lent.id, itemRequestId: lent.item_request_id, handedOverAt: lent.handed_over_at } : null,
    donation: centsToAmount(item.donation_cents),
    donationText: item.donation_text,
    hasPhoto: !!item.has_photo,
    // Ids in display order. The first one is the cover shown on tiles.
    photoIds: item.has_photo ? photoIds(ctx.db, item.id) : [],
    photoVersion: item.updated_at,
    groupIds: itemGroupIds(ctx, item.id, viewerId, item.owner_id),
    lendable: !!item.lendable,
    shelfId: item.owner_id === viewerId ? item.shelf_id : null,
    boxId: visibleBoxId(ctx, item, viewerId),
    insertId: visibleInsertId(ctx, item, viewerId),
    // What sits inside this insert that the viewer may see. Empty for an item that holds nothing.
    contents: contentsOf(ctx, item.id, viewerId),
  };
}

/** The id of the insert this item sits in: the owner always sees it, others only when the insert is visible to them. */
function visibleInsertId(ctx: Ctx, item: ItemRow, viewerId: string): string | null {
  if (!item.insert_id) return null;
  if (item.owner_id === viewerId) return item.insert_id;
  return visibleItem(ctx, viewerId, item.insert_id) ? item.insert_id : null;
}

/** The item's box id for the owner, or for another viewer only when that box is shown to them. Never leaks a hidden box. */
function visibleBoxId(ctx: Ctx, item: ItemRow, viewerId: string): string | null {
  if (!item.box_id) return null;
  if (item.owner_id === viewerId) return item.box_id;
  return boxSharedWith(ctx, viewerId, item.box_id) ? item.box_id : null;
}

/** Validates the chosen groups: all must be groups the owner is in. An empty list is fine for a private item. */
function ownerGroups(ctx: Ctx, userId: string, value: unknown): string[] {
  const ids = stringArray(value, "groupIds", 50);
  for (const id of ids) if (!isMember(ctx, userId, id)) throw new HttpError(400, "you can only share with groups you are in");
  return ids;
}

/** The lendable flag of a body: absent keeps the fallback, anything but a boolean is a 400. */
function lendableValue(body: Record<string, unknown>, fallback: boolean): boolean {
  if (!("lendable" in body)) return fallback;
  if (typeof body.lendable !== "boolean") throw new HttpError(400, "lendable must be true or false");
  return body.lendable;
}

/** Tells the other members of the item's groups, once each, that it is now on the shelf. */
function announce(ctx: Ctx, user: { id: string; name: string }, itemId: string, name: string, groupIds: string[], pending: PendingPush[]): void {
  if (groupIds.length === 0) return;
  const marks = groupIds.map(() => "?").join(", ");
  const others = all<{ user_id: string }>(
    ctx.db,
    `SELECT DISTINCT user_id FROM memberships WHERE group_id IN (${marks}) AND user_id <> ? ORDER BY user_id`,
    ...groupIds,
    user.id,
  );
  for (const other of others) {
    pending.push(addNote(ctx, { userId: other.user_id, type: "item_new", title: `${user.name} added ${name}`, body: "It's now in Shared.", itemId }));
  }
  run(ctx.db, "UPDATE items SET announced_at = ? WHERE id = ?", ctx.now(), itemId);
}

/** Refuses turning an item private while a request on it is still open. */
function requireNoOpenRequests(ctx: Ctx, itemId: string): void {
  if (get(ctx.db, "SELECT 1 AS x FROM requests WHERE item_id = ? AND status IN ('pending', 'approved', 'lent')", itemId)) {
    throw new HttpError(409, "close the open requests first");
  }
}

function setGroups(ctx: Ctx, itemId: string, groupIds: string[]): void {
  run(ctx.db, "DELETE FROM item_groups WHERE item_id = ?", itemId);
  for (const groupId of groupIds) run(ctx.db, "INSERT INTO item_groups (item_id, group_id) VALUES (?, ?)", itemId, groupId);
}

export function itemRoutes(): Route[] {
  return [
    {
      method: "POST",
      path: "/api/items",
      async handler(req) {
        const user = me(req);
        const body = jsonBody(req);
        const name = text(body.name, "name", 1, 60);
        const note = longText(body.note, "note", 280);
        const donation = resolveDonation(body, { cents: null, text: null });
        const category = "category" in body ? categoryValue(body.category) : null;
        const lendable = lendableValue(body, false);
        const groupIds = "groupIds" in body ? ownerGroups(req.ctx, user.id, body.groupIds) : [];
        if (lendable && groupIds.length === 0) throw new HttpError(400, "choose at least one group");
        const boxId = idOrNull(body.boxId, "boxId");
        const insertId = idOrNull(body.insertId, "insertId");
        const id = newId();
        const now = req.ctx.now();
        const pending: PendingPush[] = [];
        tx(req.ctx.db, () => {
          // In a box (or an insert) the item takes the box's shelf, else the chosen or default shelf.
          const loose = boxId === null && insertId === null ? shelfForItem(req.ctx, user.id, body.shelfId) : null;
          const place = resolvePlacement(req.ctx, user.id, boxId, insertId, loose);
          run(
            req.ctx.db,
            "INSERT INTO items (id, owner_id, name, note, category, available, donation_cents, donation_text, lendable, shelf_id, box_id, insert_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)",
            id, user.id, name, note, category, donation.cents, donation.text, lendable ? 1 : 0, place.shelf_id, place.box_id, place.insert_id, now, now,
          );
          setGroups(req.ctx, id, groupIds);
          if (lendable) announce(req.ctx, user, id, name, groupIds, pending);
        });
        await flush(req.ctx, pending);
        return new Reply(201, { item: itemView(req.ctx, requireVisibleItem(req.ctx, user.id, id), user.id) });
      },
    },
    {
      method: "GET",
      path: "/api/items/mine",
      handler(req) {
        const user = me(req);
        const rows = all<ItemRow>(req.ctx.db, `${ITEM_SELECT} WHERE i.owner_id = ? ORDER BY i.created_at DESC, i.id`, user.id);
        return { items: rows.map((row) => itemView(req.ctx, row, user.id)) };
      },
    },
    {
      method: "GET",
      path: "/api/groups/:id/items",
      handler(req) {
        const user = me(req);
        requireMember(req.ctx, user.id, req.params.id);
        const rows = all<ItemRow>(
          req.ctx.db,
          `${ITEM_SELECT} WHERE i.lendable = 1 AND EXISTS (SELECT 1 FROM item_groups ig WHERE ig.item_id = i.id AND ig.group_id = ?)
           ORDER BY i.created_at DESC, i.id`,
          req.params.id,
        );
        let items = rows.map((row) => itemView(req.ctx, row, user.id));
        if (req.query.get("available") === "1") items = items.filter((item) => item.status === "available");
        return { items };
      },
    },
    {
      method: "GET",
      path: "/api/items/:id",
      handler(req) {
        const user = me(req);
        const item = requireVisibleItem(req.ctx, user.id, req.params.id);
        const mine = all<{ id: string }>(
          req.ctx.db,
          "SELECT id FROM requests WHERE item_id = ? AND borrower_id = ? AND status IN ('pending', 'approved', 'lent') ORDER BY created_at",
          item.id,
          user.id,
        ).map((row) => row.id);
        return {
          item: itemView(req.ctx, item, user.id),
          history: itemHistory(req.ctx, item.id, user.id),
          myRequestIds: mine,
          // For a borrower: their thread with the owner has something they have not opened. Owners get false here (their threads are per borrower).
          unreadMessages: item.owner_id !== user.id && threadUnread(req.ctx, item.id, user.id, user.id),
        };
      },
    },
    {
      method: "PATCH",
      path: "/api/items/:id",
      async handler(req) {
        const user = me(req);
        const item = requireOwnedItem(req.ctx, user.id, req.params.id);
        const body = jsonBody(req);
        const name = "name" in body ? text(body.name, "name", 1, 60) : item.name;
        const note = "note" in body ? longText(body.note, "note", 280) : item.note;
        const donation = resolveDonation(body, { cents: item.donation_cents, text: item.donation_text });
        const category = "category" in body ? categoryValue(body.category) : item.category;
        let available = item.available;
        if ("available" in body) {
          if (typeof body.available !== "boolean") throw new HttpError(400, "available must be true or false");
          available = body.available ? 1 : 0;
        }
        const groupIds = "groupIds" in body ? ownerGroups(req.ctx, user.id, body.groupIds) : null;
        const lendable = lendableValue(body, !!item.lendable);
        const pending: PendingPush[] = [];
        tx(req.ctx.db, () => {
          const effective = groupIds ?? all<{ group_id: string }>(req.ctx.db, "SELECT group_id FROM item_groups WHERE item_id = ?", item.id).map((row) => row.group_id);
          if (lendable && effective.length === 0) throw new HttpError(400, "choose at least one group");
          if (item.lendable && !lendable) requireNoOpenRequests(req.ctx, item.id);
          const shelfId = "shelfId" in body ? shelfForItem(req.ctx, user.id, body.shelfId) : item.shelf_id;
          // An insert in a box sits on its box's shelf, so only the boxes routes may move it.
          if ((item.box_id || item.insert_id) && shelfId !== item.shelf_id) throw new HttpError(409, "take it out of its box first");
          run(
            req.ctx.db,
            "UPDATE items SET name = ?, note = ?, category = ?, donation_cents = ?, donation_text = ?, available = ?, lendable = ?, shelf_id = ?, updated_at = ? WHERE id = ?",
            name, note, category, donation.cents, donation.text, available, lendable ? 1 : 0, shelfId, req.ctx.now(), item.id,
          );
          if (shelfId !== item.shelf_id) run(req.ctx.db, "UPDATE items SET shelf_id = ? WHERE insert_id = ?", shelfId, item.id);
          if (groupIds) setGroups(req.ctx, item.id, groupIds);
          if (lendable && item.announced_at === null) announce(req.ctx, user, item.id, name, effective, pending);
        });
        await flush(req.ctx, pending);
        return { item: itemView(req.ctx, requireVisibleItem(req.ctx, user.id, item.id), user.id) };
      },
    },
    {
      method: "DELETE",
      path: "/api/items/:id",
      async handler(req) {
        const user = me(req);
        const item = requireOwnedItem(req.ctx, user.id, req.params.id);
        if (lentRequest(req.ctx, item.id)) throw new HttpError(409, "mark it returned before deleting it");
        const pending: PendingPush[] = [];
        tx(req.ctx.db, () => {
          const open = all<{ id: string; borrower_id: string }>(
            req.ctx.db,
            "SELECT id, borrower_id FROM requests WHERE item_id = ? AND status IN ('pending', 'approved')",
            item.id,
          );
          for (const request of open) {
            pending.push(
              addNote(req.ctx, { userId: request.borrower_id, type: "item_removed", title: "Item removed", body: `${user.name} removed ${item.name}, so your request is closed.` }),
            );
          }
          run(req.ctx.db, "DELETE FROM items WHERE id = ?", item.id);
        });
        await flush(req.ctx, pending);
        return { ok: true };
      },
    },
  ];
}
