import { requireMember } from "../access.js";
import { flush } from "../notify.js";
import { HttpError, Reply, jsonBody, me, type Req, type Route } from "../types.js";
import { text } from "../validate.js";
import { closeWanted, findWanted, listOpen, postWanted, replyHave, wantedView } from "./store.js";

export const WANTED_MAX = 200;

/** The request if the caller is in its group. A missing request and a foreign one are the same 404. */
function visible(req: Req, id: string) {
  const user = me(req);
  const row = findWanted(req.ctx, id);
  if (!row) throw new HttpError(404, "not found");
  requireMember(req.ctx, user.id, row.group_id);
  return { user, row };
}

/** Wanted requests. Every route checks membership first and answers 404 to a non-member, like the chat. */
export function wantedRoutes(): Route[] {
  return [
    {
      method: "GET",
      path: "/api/groups/:id/wanted",
      handler(req) {
        const user = me(req);
        requireMember(req.ctx, user.id, req.params.id);
        return { wanted: listOpen(req.ctx, req.params.id, user.id) };
      },
    },
    {
      method: "POST",
      path: "/api/groups/:id/wanted",
      handler(req) {
        const user = me(req);
        requireMember(req.ctx, user.id, req.params.id);
        const body = text(jsonBody(req).text, "text", 1, WANTED_MAX);
        const id = postWanted(req.ctx, req.params.id, user.id, body);
        return new Reply(201, { wanted: wantedView(req.ctx, id, user.id) });
      },
    },
    {
      method: "GET",
      path: "/api/wanted/:id",
      handler(req) {
        const { user, row } = visible(req, req.params.id);
        return { wanted: wantedView(req.ctx, row.id, user.id) };
      },
    },
    {
      method: "POST",
      path: "/api/wanted/:id/reply",
      async handler(req) {
        const { user, row } = visible(req, req.params.id);
        const push = replyHave(req.ctx, row, user);
        await flush(req.ctx, [push]);
        return new Reply(201, { wanted: wantedView(req.ctx, row.id, user.id) });
      },
    },
    {
      method: "POST",
      path: "/api/wanted/:id/close",
      handler(req) {
        const { user, row } = visible(req, req.params.id);
        if (row.author_id !== user.id) throw new HttpError(403, "only the author can close it");
        closeWanted(req.ctx, row.id);
        return { wanted: wantedView(req.ctx, row.id, user.id) };
      },
    },
  ];
}
