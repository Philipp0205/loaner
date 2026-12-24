import { ITEM_SELECT, VISIBLE, requireMember, type ItemRow } from "../access.js";
import { all } from "../db.js";
import { boxHistory } from "../history/store.js";
import { itemView } from "../routes-items.js";
import { HttpError, Reply, jsonBody, me, type Ctx, type Route } from "../types.js";
import { emojiValue, longText, text } from "../validate.js";
import { BOX_COLORS, boxById, boxGroupIds, boxSharedWith, colorValue, createBox, deleteBox, groupBoxes, ownerGroupIds, updateBox, type BoxChanges, type BoxRow } from "./store.js";
import { idOrNull, putInBox } from "./placement.js";
import { sizeOf, sizeValue } from "./sizes.js";
import { isTopLevel } from "./contents.js";

type InsertView = ReturnType<typeof itemView> & { slot?: { state: string; to?: { id: string; name: string }; until?: string; requestId?: string; itemRequestId?: string; handedOverAt?: number | null } };

/** The lendable flag of a body: absent keeps the fallback, anything but a boolean is a 400. */
function lendableValue(body: Record<string, unknown>): boolean | undefined {
  if (!("lendable" in body)) return undefined;
  if (typeof body.lendable !== "boolean") throw new HttpError(400, "lendable must be true or false");
  return body.lendable;
}

/** The transparent flag of a body: absent is undefined, anything but a boolean is a 400. */
function transparentValue(body: Record<string, unknown>): boolean | undefined {
  if (!("transparent" in body)) return undefined;
  if (typeof body.transparent !== "boolean") throw new HttpError(400, "transparent must be true or false");
  return body.transparent;
}

/** What the API shows about one box to one viewer, with the inserts the caller already chose to show. */
export function boxView(ctx: Ctx, box: BoxRow, viewerId: string, inserts: InsertView[]) {
  const owner = box.owner_id === viewerId;
  return {
    id: box.id,
    name: box.name,
    note: box.note ?? "",
    color: box.color,
    size: sizeOf(box.size),
    transparent: !!box.transparent,
    emoji: box.emoji ?? null,
    lendable: !!box.lendable,
    example: !!box.is_example,
    mine: owner,
    owner: ownerOf(ctx, box.owner_id),
    shelfId: owner ? box.shelf_id : null,
    position: box.position,
    groupIds: boxGroupIds(ctx, box.id, viewerId, box.owner_id),
    count: inserts.length,
    inserts,
  };
}

function ownerOf(ctx: Ctx, userId: string): { id: string; name: string } {
  const rows = all<{ id: string; name: string }>(ctx.db, "SELECT id, name FROM users WHERE id = ?", userId);
  return rows[0] ?? { id: userId, name: "?" };
}

/**
 * My boxes' inserts: every insert in the box for the owner, filtered by the visibility rule for anyone else
 * (private inserts never reach a non-owner). Each carries its slot for the open-box screen: "in" (free now) or
 * "out" with who has it and until when.
 */
function insertsOf(ctx: Ctx, boxId: string, viewerId: string): InsertView[] {
  const rows = all<ItemRow>(ctx.db, `${ITEM_SELECT} WHERE i.box_id = ? AND i.insert_id IS NULL AND ${VISIBLE} ORDER BY i.created_at DESC, i.id`, boxId, viewerId, viewerId);
  return rows.map((row) => {
    const view = itemView(ctx, row, viewerId);
    const slot = view.lent
      ? {
          state: "out",
          to: view.lent.to,
          until: view.lent.until,
          requestId: view.lent.requestId,
          itemRequestId: view.lent.itemRequestId,
          handedOverAt: view.lent.handedOverAt,
        }
      : { state: "in" };
    return { ...view, slot };
  });
}

/**
 * The group Shelf for one group: the boxes shown in it with their shown inserts, and the shown inserts that
 * do not sit inside a shown box as loose. `anyLent` ignores the available filter, so the app knows when to offer it. An insert's own lendable flag and groups decide if it shows at all.
 */
function groupShelf(ctx: Ctx, viewerId: string, groupId: string, availableOnly: boolean) {
  const rows = all<ItemRow>(
    ctx.db,
    `${ITEM_SELECT} WHERE i.lendable = 1 AND EXISTS (SELECT 1 FROM item_groups ig WHERE ig.item_id = i.id AND ig.group_id = ?)
     ORDER BY i.created_at DESC, i.id`,
    groupId,
  );
  let views = rows.filter(isTopLevel).map((row) => ({ row, view: itemView(ctx, row, viewerId) }));
  const anyLent = views.some((entry) => entry.view.status === "lent");
  if (availableOnly) views = views.filter((entry) => entry.view.status === "available");
  const boxes = groupBoxes(ctx, groupId);
  const shown = new Set(boxes.map((box) => box.id));
  return {
    anyLent,
    boxes: boxes.map((box) => boxView(ctx, box, viewerId, views.filter((entry) => entry.row.box_id === box.id).map((entry) => entry.view))),
    loose: views.filter((entry) => !entry.row.box_id || !shown.has(entry.row.box_id)).map((entry) => entry.view),
  };
}

/** One box for one viewer: the owner sees all of it, a member only a box shared with them, and only the inserts they may see. Adds the loan history. */
export function boxPage(ctx: Ctx, viewerId: string, boxId: string) {
  const box = boxById(ctx, boxId);
  if (!box || (box.owner_id !== viewerId && !boxSharedWith(ctx, viewerId, box.id))) throw new HttpError(404, "box not found");
  return { ...boxView(ctx, box, viewerId, insertsOf(ctx, box.id, viewerId)), history: boxHistory(ctx, box.id) };
}

/** The changes a PATCH body asks for. Each field is optional and validated. */
function changesFrom(ctx: Ctx, userId: string, body: Record<string, unknown>): BoxChanges {
  const changes: BoxChanges = {};
  if ("name" in body) changes.name = text(body.name, "name", 1, 40);
  if ("note" in body) changes.note = longText(body.note, "note", 280);
  if ("color" in body) changes.color = colorValue(body.color);
  if ("size" in body) changes.size = sizeValue(body.size);
  const transparent = transparentValue(body);
  if (transparent !== undefined) changes.transparent = transparent;
  if ("emoji" in body) changes.emoji = emojiValue(body.emoji);
  const lendable = lendableValue(body);
  if (lendable !== undefined) changes.lendable = lendable;
  if ("groupIds" in body) changes.groupIds = ownerGroupIds(ctx, userId, body.groupIds);
  if ("shelfId" in body) {
    if (typeof body.shelfId !== "string") throw new HttpError(400, "shelfId must be text");
    changes.shelfId = body.shelfId;
  }
  return changes;
}

/** Box routes. Everything that changes data is owner only, and other people's boxes and inserts are 404. */
export function boxRoutes(): Route[] {
  return [
    {
      method: "POST",
      path: "/api/boxes",
      handler(req) {
        const user = me(req);
        const body = jsonBody(req);
        const name = text(body.name, "name", 1, 40);
        const color = "color" in body ? colorValue(body.color) : BOX_COLORS[0];
        const lendable = lendableValue(body) ?? false;
        const groupIds = "groupIds" in body ? ownerGroupIds(req.ctx, user.id, body.groupIds) : [];
        const size = "size" in body ? sizeValue(body.size) : undefined;
        const transparent = transparentValue(body);
        const emoji = emojiValue(body.emoji);
        const box = createBox(req.ctx, user.id, { name, color, lendable, groupIds, shelfId: body.shelfId, size, transparent, emoji });
        return new Reply(201, { box: boxView(req.ctx, box, user.id, []) });
      },
    },
    {
      method: "GET",
      path: "/api/boxes/:id",
      handler: (req) => ({ box: boxPage(req.ctx, me(req).id, req.params.id) }),
    },
    {
      method: "PATCH",
      path: "/api/boxes/:id",
      handler(req) {
        const user = me(req);
        updateBox(req.ctx, user.id, req.params.id, changesFrom(req.ctx, user.id, jsonBody(req)));
        return { box: boxPage(req.ctx, user.id, req.params.id) };
      },
    },
    {
      method: "DELETE",
      path: "/api/boxes/:id",
      handler(req) {
        deleteBox(req.ctx, me(req).id, req.params.id);
        return { ok: true };
      },
    },
    {
      method: "PUT",
      path: "/api/items/:id/box",
      handler(req) {
        const user = me(req);
        const { boxId, expectBoxId, insertId } = jsonBody(req);
        if (boxId !== null && typeof boxId !== "string") throw new HttpError(400, "boxId must be text or null");
        if (expectBoxId !== undefined && expectBoxId !== null && typeof expectBoxId !== "string") throw new HttpError(400, "expectBoxId must be text or null");
        putInBox(req.ctx, user.id, req.params.id, boxId, expectBoxId, idOrNull(insertId, "insertId"));
        return { ok: true };
      },
    },
    {
      method: "GET",
      path: "/api/groups/:id/shelf",
      handler(req) {
        const user = me(req);
        requireMember(req.ctx, user.id, req.params.id);
        return groupShelf(req.ctx, user.id, req.params.id, req.query.get("available") === "1");
      },
    },
  ];
}
