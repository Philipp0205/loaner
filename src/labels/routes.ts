import { boxPage } from "../boxes/routes.js";
import { createRateLimiter } from "../app-kit/index.ts";
import { HttpError, Reply, me, type Ctx, type Route } from "../types.js";
import { boxForCode, boxForToken, labelFor, reprintLabel, type LabelRow } from "./store.js";

const MISSING = "label not found";

/** What the owner sees of a label: the token, the short code and the URL the QR holds. */
function labelView(ctx: Ctx, label: LabelRow) {
  return { token: label.token, code: label.code, url: `${ctx.config.appOrigin}/app#/b/${label.token}`, createdAt: label.created_at };
}

/**
 * Label routes. Owner only: get or create the label, and print a new one (the old sticker stops working).
 * Everyone signed in may resolve a token or code, but only to a box they may see, else one plain 404.
 */
export function labelRoutes(): Route[] {
  // 30 typed lookups per person per 10 minutes, so a short code cannot be brute-forced.
  const codeLimit = createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 });
  return [
    {
      method: "GET",
      path: "/api/boxes/:id/label",
      handler(req) {
        const user = me(req);
        return { label: labelView(req.ctx, labelFor(req.ctx, user.id, req.params.id)) };
      },
    },
    {
      method: "POST",
      path: "/api/boxes/:id/label/reprint",
      handler(req) {
        const user = me(req);
        return new Reply(201, { label: labelView(req.ctx, reprintLabel(req.ctx, user.id, req.params.id)) });
      },
    },
    {
      method: "GET",
      path: "/api/labels/code/:code",
      handler(req) {
        const user = me(req);
        if (!codeLimit.hit(user.id, req.ctx.now())) throw new HttpError(429, "Too many tries. Wait a few minutes and try again.");
        const box = boxForCode(req.ctx, user.id, req.params.code);
        if (!box) throw new HttpError(404, MISSING);
        return { box: boxPage(req.ctx, user.id, box.id) };
      },
    },
    {
      method: "GET",
      path: "/api/labels/:token",
      handler(req) {
        const user = me(req);
        const box = boxForToken(req.ctx, user.id, req.params.token);
        if (!box) throw new HttpError(404, MISSING);
        return { box: boxPage(req.ctx, user.id, box.id) };
      },
    },
  ];
}
