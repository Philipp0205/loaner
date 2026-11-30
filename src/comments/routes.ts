import { requireVisibleItem } from "../access.js";
import { addNote, flush } from "../notify.js";
import { HttpError, Reply, jsonBody, me, type Route } from "../types.js";
import { requiredLongText } from "../validate.js";
import { addComment, commentView, findComment, listComments, removeComment } from "./store.js";

export const COMMENT_MAX = 500;

/**
 * Comments on an item, shared by everyone who can see it. A non-member gets 404 for the item, and for
 * a comment on an item they cannot see. Only the author can delete. The text never goes into an alert or a push.
 */
export function commentRoutes(): Route[] {
  return [
    {
      method: "GET",
      path: "/api/items/:id/comments",
      handler(req) {
        const user = me(req);
        const item = requireVisibleItem(req.ctx, user.id, req.params.id);
        return { comments: listComments(req.ctx, item.id).map((row) => commentView(row, user.id)) };
      },
    },
    {
      method: "POST",
      path: "/api/items/:id/comments",
      async handler(req) {
        const user = me(req);
        const item = requireVisibleItem(req.ctx, user.id, req.params.id);
        const text = requiredLongText(jsonBody(req).text, "comment", COMMENT_MAX);
        const id = addComment(req.ctx, item.id, user.id, text);
        // Only the owner hears about it, and never the owner's own comment.
        if (item.owner_id !== user.id) {
          const push = addNote(req.ctx, {
            userId: item.owner_id, type: "item_comment", itemId: item.id,
            title: "New comment", body: `${user.name} left a comment on ${item.name}.`,
          });
          // The push is generic (no name, no text). A tap opens the item.
          await flush(req.ctx, [{ ...push, body: "New comment", url: `/#/item/${item.id}` }]);
        }
        return new Reply(201, { comment: commentView(findComment(req.ctx, id)!, user.id) });
      },
    },
    {
      method: "DELETE",
      path: "/api/comments/:id",
      handler(req) {
        const user = me(req);
        const row = findComment(req.ctx, req.params.id);
        if (!row) throw new HttpError(404, "comment not found");
        requireVisibleItem(req.ctx, user.id, row.item_id);
        if (row.author_id !== user.id) throw new HttpError(403, "you can only delete your own comments");
        removeComment(req.ctx, row.id);
        return { ok: true };
      },
    },
  ];
}
