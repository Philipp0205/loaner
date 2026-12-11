import { tx } from "../db.js";
import { boxById, boxSharedWith } from "../boxes/store.js";
import { addNote, flush, type PendingPush } from "../notify.js";
import { requestView, requireRequest, span } from "../routes-requests.js";
import { HttpError, Reply, jsonBody, me, type Ctx, type Route } from "../types.js";
import { date } from "../validate.js";
import { hasTwinBoxRequest, includedInserts, insertBoxLoan, leftBehind, loanDates } from "./store.js";

/** The box a borrower may ask for: 404 when hidden, 403 when it is theirs, 409 when not lendable. */
function borrowableBox(ctx: Ctx, userId: string, boxId: string) {
  const box = boxById(ctx, boxId);
  // A box the person cannot see is a 404, like everywhere else. Only then can it be their own.
  if (!box || (box.owner_id !== userId && !boxSharedWith(ctx, userId, box.id))) throw new HttpError(404, "box not found");
  if (box.owner_id === userId) throw new HttpError(403, "you cannot request your own box");
  if (!box.lendable) throw new HttpError(409, "this box is not lendable right now");
  return box;
}

/**
 * Whole-box loan routes. One request makes a parent row for the box and a child row per included insert, in one
 * transaction, and tells the owner once. Approve, decline, cancel, handover and return live in routes-requests.
 */
export function loanRoutes(): Route[] {
  return [
    {
      // What a loan for these dates would take: the same rule as the request itself, so the sheet never promises more.
      method: "GET",
      path: "/api/boxes/:id/preview",
      handler(req) {
        const user = me(req);
        const box = borrowableBox(req.ctx, user.id, req.params.id);
        const from = date(req.query.get("from"), "from");
        const until = date(req.query.get("until"), "until");
        const inserts = includedInserts(req.ctx, box.id, user.id, from, until);
        return { included: inserts.map((insert) => insert.name), stayedBehind: leftBehind(req.ctx, box.id, user.id, inserts) };
      },
    },
    {
      method: "POST",
      path: "/api/boxes/:id/requests",
      async handler(req) {
        const user = me(req);
        const box = borrowableBox(req.ctx, user.id, req.params.id);
        const dates = loanDates(req.ctx, jsonBody(req));
        const pending: PendingPush[] = [];
        let parentId = "";
        let stayed: string[] = [];
        tx(req.ctx.db, () => {
          const inserts = includedInserts(req.ctx, box.id, user.id, dates.from, dates.until);
          if (!inserts.length) throw new HttpError(409, "nothing in this box is free for those dates");
          if (hasTwinBoxRequest(req.ctx, box.id, user.id, dates.from, dates.until)) throw new HttpError(409, "you already asked for those dates");
          stayed = leftBehind(req.ctx, box.id, user.id, inserts);
          parentId = insertBoxLoan(req.ctx, box.id, user.id, dates, inserts);
          const n = inserts.length;
          pending.push(
            addNote(req.ctx, {
              userId: box.owner_id, type: "request_new", requestId: parentId,
              title: "New request",
              body: `${user.name} would like the ${box.name} (${n === 1 ? "1 insert" : `${n} inserts`}), ${span(dates.from, dates.until)}.`,
            }),
          );
        });
        await flush(req.ctx, pending);
        return new Reply(201, { request: requestView(req.ctx, requireRequest(req.ctx, user, parentId), user.id), stayedBehind: stayed });
      },
    },
  ];
}
