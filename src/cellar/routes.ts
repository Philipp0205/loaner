import { ITEM_SELECT, type ItemRow } from "../access.js";
import { isTopLevel } from "../boxes/contents.js";
import { boxView } from "../boxes/routes.js";
import { listBoxes } from "../boxes/store.js";
import { all, tx } from "../db.js";
import { itemView } from "../routes-items.js";
import { HttpError, Reply, jsonBody, me, type Ctx, type Route } from "../types.js";
import { stringArray, text } from "../validate.js";
import { createShelf, deleteShelf, ensureShelf, renameShelf, reorderShelves, type ShelfRow } from "./store.js";

function shelfView(shelf: ShelfRow, boxes: unknown[], inserts: unknown[]) {
  return { id: shelf.id, name: shelf.name, position: shelf.position, boxes, inserts };
}

/** My shelves in order, each with its boxes (with their inserts) and its loose inserts. Private ones are included. */
function cellar(ctx: Ctx, userId: string) {
  const shelves = ensureShelf(ctx, userId);
  const rows = all<ItemRow>(ctx.db, `${ITEM_SELECT} WHERE i.owner_id = ? ORDER BY i.created_at DESC, i.id`, userId);
  const views = rows.filter(isTopLevel).map((row) => ({ shelfId: row.shelf_id, boxId: row.box_id, view: itemView(ctx, row, userId) }));
  const boxes = listBoxes(ctx, userId);
  return shelves.map((shelf) => {
    const shelfBoxes = boxes
      .filter((box) => box.shelf_id === shelf.id)
      .map((box) => boxView(ctx, box, userId, views.filter((entry) => entry.boxId === box.id).map((entry) => entry.view)));
    const loose = views.filter((entry) => entry.shelfId === shelf.id && !entry.boxId).map((entry) => entry.view);
    return shelfView(shelf, shelfBoxes, loose);
  });
}

/** Cellar routes: everything is scoped to the signed-in user, and other people's shelves are 404. */
export function cellarRoutes(): Route[] {
  return [
    { method: "GET", path: "/api/cellar", handler: (req) => ({ shelves: tx(req.ctx.db, () => cellar(req.ctx, me(req).id)) }) },
    {
      method: "POST",
      path: "/api/shelves",
      handler(req) {
        const user = me(req);
        const name = text(jsonBody(req).name, "name", 1, 40);
        const shelf = tx(req.ctx.db, () => createShelf(req.ctx, user.id, name));
        return new Reply(201, { shelf: shelfView(shelf, [], []) });
      },
    },
    {
      method: "PUT",
      path: "/api/shelves/order",
      handler(req) {
        const user = me(req);
        const body = jsonBody(req);
        const ids = stringArray(body.ids, "ids", 200);
        if (ids.length !== (body.ids as unknown[]).length) throw new HttpError(400, "ids must list each shelf once");
        reorderShelves(req.ctx, user.id, ids);
        return { shelves: cellar(req.ctx, user.id) };
      },
    },
    {
      method: "PATCH",
      path: "/api/shelves/:id",
      handler(req) {
        const user = me(req);
        const shelf = renameShelf(req.ctx, user.id, req.params.id, text(jsonBody(req).name, "name", 1, 40));
        return { shelf: { id: shelf.id, name: shelf.name, position: shelf.position } };
      },
    },
    {
      method: "DELETE",
      path: "/api/shelves/:id",
      handler(req) {
        deleteShelf(req.ctx, me(req).id, req.params.id);
        return { ok: true };
      },
    },
  ];
}
