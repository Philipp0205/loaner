import { HAS_PHOTO, requireVisibleItem } from "./access.js";
import { newId } from "./code.js";
import { all, get, run, tx } from "./db.js";
import { anyLentElsewhere, childrenOf, loanDates, updateChildren } from "./loans/store.js";
import { addNote, flush, type PendingPush } from "./notify.js";
import { isoDate, shortDate } from "./time.js";
import { HttpError, Reply, jsonBody, me, type Ctx, type Route, type User } from "./types.js";
import { threadUnread } from "./routes-messages.js";
import { longText } from "./validate.js";

export type RequestRow = {
  id: string;
  item_id: string | null;
  box_id: string | null;
  parent_request_id: string | null;
  box_color: string | null;
  box_inserts: number;
  item_name: string;
  item_has_photo: number;
  item_updated_at: number;
  owner_id: string;
  owner_name: string;
  borrower_id: string;
  borrower_name: string;
  from_date: string;
  until_date: string;
  message: string;
  reply: string;
  status: string;
  auto_declined: number;
  created_at: number;
  decided_at: number | null;
  handed_over_at: number | null;
  returned_at: number | null;
};

/**
 * A request joined to what it is about. A whole-box parent row has item_id NULL, so items and boxes are both
 * LEFT JOINs and the owner and the name come from whichever is set. box_inserts counts the children still in the loan.
 */
const REQUEST_SELECT = `
  SELECT r.id, r.item_id, r.box_id, r.parent_request_id, bx.color AS box_color,
         (SELECT COUNT(*) FROM requests c WHERE c.parent_request_id = r.id AND NOT (c.status = 'declined' AND c.auto_declined = 1)) AS box_inserts,
         COALESCE(i.name, bx.name) AS item_name, ${HAS_PHOTO} AS item_has_photo, COALESCE(i.updated_at, bx.updated_at) AS item_updated_at,
         COALESCE(i.owner_id, bx.owner_id) AS owner_id, o.name AS owner_name,
         r.borrower_id, b.name AS borrower_name, r.from_date, r.until_date, r.message, r.reply,
         r.status, r.auto_declined, r.created_at, r.decided_at, r.handed_over_at, r.returned_at
  FROM requests r
  LEFT JOIN items i ON i.id = r.item_id
  LEFT JOIN boxes bx ON bx.id = r.box_id
  JOIN users o ON o.id = COALESCE(i.owner_id, bx.owner_id)
  JOIN users b ON b.id = r.borrower_id`;

/** What the API shows about one request. A box request carries `box` and an item with a null id. */
export function requestView(ctx: Ctx, row: RequestRow, viewerId: string) {
  return {
    id: row.id,
    item: { id: row.item_id, name: row.item_name, hasPhoto: !!row.item_has_photo, photoVersion: row.item_updated_at },
    box: row.box_id ? { id: row.box_id, name: row.item_name, color: row.box_color, inserts: row.box_inserts } : null,
    partOfBox: !!row.parent_request_id,
    owner: { id: row.owner_id, name: row.owner_name },
    borrower: { id: row.borrower_id, name: row.borrower_name },
    from: row.from_date,
    until: row.until_date,
    message: row.message,
    reply: row.reply,
    status: row.status,
    autoDeclined: !!row.auto_declined,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    handedOverAt: row.handed_over_at,
    returnedAt: row.returned_at,
    // The (item, borrower) thread has something the viewer has not opened yet. A box loan has no thread.
    unreadMessages: row.item_id ? threadUnread(ctx, row.item_id, row.borrower_id, viewerId) : false,
  };
}

/** A request the caller is part of (as owner or borrower). Anyone else gets 404. */
export function requireRequest(ctx: Ctx, user: User, id: string): RequestRow {
  const row = get<RequestRow>(ctx.db, `${REQUEST_SELECT} WHERE r.id = ?`, id);
  if (!row || (row.owner_id !== user.id && row.borrower_id !== user.id)) throw new HttpError(404, "request not found");
  return row;
}

/** Child rows of a box loan move only with their parent, so acting on one directly is a 409. */
function requireTopLevel(row: RequestRow): void {
  if (row.parent_request_id) throw new HttpError(409, "this is part of a box loan; use the box request");
}

function requireOwner(user: User, row: RequestRow): void {
  if (row.owner_id !== user.id) throw new HttpError(403, "only the owner can do that");
}

/** True when two inclusive date ranges share a day. */
export function overlaps(aFrom: string, aUntil: string, bFrom: string, bUntil: string): boolean {
  return aFrom <= bUntil && bFrom <= aUntil;
}

/** Another approved or lent request on this item that shares a day with the range. */
function conflictingBooking(ctx: Ctx, itemId: string, from: string, until: string, exceptId: string): { id: string } | undefined {
  return get<{ id: string }>(
    ctx.db,
    "SELECT id FROM requests WHERE item_id = ? AND id <> ? AND status IN ('approved', 'lent') AND from_date <= ? AND until_date >= ?",
    itemId,
    exceptId,
    until,
    from,
  );
}

/** The dates as short text: "12 Dec" or "12 to 13 Dec". */
export function span(from: string, until: string): string {
  return from === until ? shortDate(from) : `${shortDate(from)} to ${shortDate(until)}`;
}

/** What a request is about in a note: the item name, or "the Camping box (5 inserts)" for a box loan. */
export function what(row: RequestRow): string {
  if (!row.box_id) return row.item_name;
  return `the ${row.item_name} (${row.box_inserts === 1 ? "1 insert" : `${row.box_inserts} inserts`})`;
}

/** The note fields every request note shares: the item (null for a box loan) and the request id. */
const ref = (row: RequestRow) => ({ itemId: row.item_id, requestId: row.id });

/** Everyone else waiting on these dates for this insert loses them. Only single item requests, not box children. */
function closeOthers(ctx: Ctx, row: RequestRow, itemId: string, name: string, pending: PendingPush[]): void {
  const others = all<{ id: string; borrower_id: string }>(
    ctx.db,
    "SELECT id, borrower_id FROM requests WHERE item_id = ? AND id <> ? AND parent_request_id IS NULL AND status = 'pending' AND from_date <= ? AND until_date >= ?",
    itemId, row.id, row.until_date, row.from_date,
  );
  for (const other of others) {
    run(ctx.db, "UPDATE requests SET status = 'declined', auto_declined = 1, decided_at = ? WHERE id = ?", ctx.now(), other.id);
    pending.push(
      addNote(ctx, {
        userId: other.borrower_id, type: "blocked", itemId, requestId: other.id,
        title: "Dates no longer free",
        body: `Someone else got these dates for ${name}. Your request was closed.`,
      }),
    );
  }
}

/**
 * Approves a box parent. Each pending child is re-checked: one that now overlaps another approved or lent booking
 * is dropped (declined, auto_declined 1). With no child left the approve fails and nothing changes.
 * Returns the dropped inserts. Call inside a transaction.
 */
function approveBox(ctx: Ctx, row: RequestRow, reply: string, pending: PendingPush[]): { id: string; name: string }[] {
  const dropped: { id: string; name: string }[] = [];
  const kept = [];
  for (const child of childrenOf(ctx, row.id, ["pending"])) {
    if (conflictingBooking(ctx, child.item_id, row.from_date, row.until_date, child.id)) {
      run(ctx.db, "UPDATE requests SET status = 'declined', auto_declined = 1, decided_at = ? WHERE id = ?", ctx.now(), child.id);
      dropped.push({ id: child.item_id, name: child.item_name });
    } else kept.push(child);
  }
  if (!kept.length) throw new HttpError(409, "nothing in this box is free for those dates any more");
  const now = ctx.now();
  run(ctx.db, "UPDATE requests SET status = 'approved', reply = ?, decided_at = ? WHERE id = ?", reply, now, row.id);
  updateChildren(ctx, row.id, ["pending"], "status = 'approved', reply = ?, decided_at = ?", reply, now);
  for (const child of kept) closeOthers(ctx, row, child.item_id, child.item_name, pending);
  return dropped;
}

export function requestRoutes(): Route[] {
  return [
    {
      method: "POST",
      path: "/api/items/:id/requests",
      async handler(req) {
        const user = me(req);
        const item = requireVisibleItem(req.ctx, user.id, req.params.id);
        if (item.owner_id === user.id) throw new HttpError(403, "you cannot request your own item");
        const { from, until, message } = loanDates(req.ctx, jsonBody(req));
        if (!item.available) throw new HttpError(409, "this item is paused right now");
        const id = newId();
        const pending: PendingPush[] = [];
        tx(req.ctx.db, () => {
          if (conflictingBooking(req.ctx, item.id, from, until, id)) throw new HttpError(409, "those dates are already taken");
          const twin = get(
            req.ctx.db,
            "SELECT 1 AS x FROM requests WHERE item_id = ? AND borrower_id = ? AND status = 'pending' AND parent_request_id IS NULL AND from_date <= ? AND until_date >= ?",
            item.id, user.id, until, from,
          );
          if (twin) throw new HttpError(409, "you already asked for those dates");
          run(
            req.ctx.db,
            "INSERT INTO requests (id, item_id, borrower_id, from_date, until_date, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)",
            id, item.id, user.id, from, until, message, req.ctx.now(),
          );
          pending.push(
            addNote(req.ctx, {
              userId: item.owner_id, type: "request_new", itemId: item.id, requestId: id,
              title: "New request",
              body: `${user.name} would like ${item.name}, ${span(from, until)}.`,
            }),
          );
        });
        await flush(req.ctx, pending);
        return new Reply(201, { request: requestView(req.ctx, requireRequest(req.ctx, user, id), user.id) });
      },
    },
    {
      // role=incoming (default): requests on my items and boxes. role=outgoing: my own requests.
      // Child rows of a box loan are left out: the parent row stands for them.
      method: "GET",
      path: "/api/requests",
      handler(req) {
        const user = me(req);
        const outgoing = req.query.get("role") === "outgoing";
        const rows = all<RequestRow>(
          req.ctx.db,
          `${REQUEST_SELECT} WHERE r.parent_request_id IS NULL AND ${outgoing ? "r.borrower_id" : "COALESCE(i.owner_id, bx.owner_id)"} = ?
           ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 WHEN 'lent' THEN 2 ELSE 3 END, r.from_date, r.created_at DESC, r.id`,
          user.id,
        );
        return { requests: rows.map((row) => requestView(req.ctx, row, user.id)) };
      },
    },
    {
      method: "GET",
      path: "/api/requests/:id",
      handler(req) {
        const user = me(req);
        return { request: requestView(req.ctx, requireRequest(req.ctx, user, req.params.id), user.id) };
      },
    },
    {
      method: "POST",
      path: "/api/requests/:id/approve",
      async handler(req) {
        const user = me(req);
        const row = requireRequest(req.ctx, user, req.params.id);
        requireOwner(user, row);
        requireTopLevel(row);
        if (row.status !== "pending") throw new HttpError(409, `this request is already ${row.status}`);
        const reply = longText(jsonBody(req).reply, "reply", 280);
        const pending: PendingPush[] = [];
        let dropped: { id: string; name: string }[] = [];
        tx(req.ctx.db, () => {
          if (row.box_id) dropped = approveBox(req.ctx, row, reply, pending);
          else {
            const itemId = row.item_id as string;
            if (conflictingBooking(req.ctx, itemId, row.from_date, row.until_date, row.id)) {
              throw new HttpError(409, "those dates overlap a request you already approved or lent out");
            }
            run(req.ctx.db, "UPDATE requests SET status = 'approved', reply = ?, decided_at = ? WHERE id = ?", reply, req.ctx.now(), row.id);
            closeOthers(req.ctx, row, itemId, row.item_name, pending);
          }
          pending.push(
            addNote(req.ctx, {
              userId: row.borrower_id, type: "approved", ...ref(row),
              title: "Request approved",
              body: `${user.name} said yes to ${what(row)}, ${span(row.from_date, row.until_date)}.${reply ? ` "${reply}"` : ""}`,
            }),
          );
        });
        await flush(req.ctx, pending);
        return { request: requestView(req.ctx, requireRequest(req.ctx, user, row.id), user.id), dropped };
      },
    },
    {
      method: "POST",
      path: "/api/requests/:id/decline",
      async handler(req) {
        const user = me(req);
        const row = requireRequest(req.ctx, user, req.params.id);
        requireOwner(user, row);
        requireTopLevel(row);
        if (row.status !== "pending") throw new HttpError(409, `this request is already ${row.status}`);
        const reply = longText(jsonBody(req).reply, "reply", 280);
        tx(req.ctx.db, () => {
          const now = req.ctx.now();
          run(req.ctx.db, "UPDATE requests SET status = 'declined', reply = ?, decided_at = ? WHERE id = ?", reply, now, row.id);
          updateChildren(req.ctx, row.id, ["pending"], "status = 'declined', reply = ?, decided_at = ?", reply, now);
        });
        const pending = [
          addNote(req.ctx, {
            userId: row.borrower_id, type: "declined", ...ref(row),
            title: "Request declined",
            body: `${user.name} cannot lend ${what(row)} for ${span(row.from_date, row.until_date)}.${reply ? ` "${reply}"` : ""}`,
          }),
        ];
        await flush(req.ctx, pending);
        return { request: requestView(req.ctx, requireRequest(req.ctx, user, row.id), user.id) };
      },
    },
    {
      // The borrower withdraws a request that is still pending or approved (not yet handed over).
      method: "POST",
      path: "/api/requests/:id/cancel",
      async handler(req) {
        const user = me(req);
        const row = requireRequest(req.ctx, user, req.params.id);
        if (row.borrower_id !== user.id) throw new HttpError(403, "only the borrower can cancel");
        requireTopLevel(row);
        if (row.status !== "pending" && row.status !== "approved") throw new HttpError(409, `this request is already ${row.status}`);
        tx(req.ctx.db, () => {
          const now = req.ctx.now();
          run(req.ctx.db, "UPDATE requests SET status = 'cancelled', decided_at = ? WHERE id = ?", now, row.id);
          updateChildren(req.ctx, row.id, ["pending", "approved"], "status = 'cancelled', decided_at = ?", now);
        });
        const pending = [
          addNote(req.ctx, {
            userId: row.owner_id, type: "request_cancelled", ...ref(row),
            title: "Request cancelled",
            body: `${user.name} cancelled the request for ${what(row)}, ${span(row.from_date, row.until_date)}.`,
          }),
        ];
        await flush(req.ctx, pending);
        return { request: requestView(req.ctx, requireRequest(req.ctx, user, row.id), user.id) };
      },
    },
    {
      method: "POST",
      path: "/api/requests/:id/handover",
      async handler(req) {
        const user = me(req);
        const row = requireRequest(req.ctx, user, req.params.id);
        requireOwner(user, row);
        requireTopLevel(row);
        if (row.status !== "approved") throw new HttpError(409, row.status === "pending" ? "approve the request first" : `this request is already ${row.status}`);
        tx(req.ctx.db, () => {
          const now = req.ctx.now();
          if (row.box_id) {
            const ids = childrenOf(req.ctx, row.id, ["approved"]).map((child) => child.item_id);
            if (anyLentElsewhere(req.ctx, row.id, ids)) throw new HttpError(409, "an insert of this box is still lent out to someone else");
            updateChildren(req.ctx, row.id, ["approved"], "status = 'lent', handed_over_at = ?", now);
          } else if (get(req.ctx.db, "SELECT 1 AS x FROM requests WHERE item_id = ? AND status = 'lent'", row.item_id)) {
            throw new HttpError(409, "this item is still lent out to someone else");
          }
          run(req.ctx.db, "UPDATE requests SET status = 'lent', handed_over_at = ? WHERE id = ?", now, row.id);
        });
        const pending = [
          addNote(req.ctx, {
            userId: row.borrower_id, type: "handed_over", ...ref(row),
            title: "Handed over",
            body: `You have ${what(row)} from ${user.name}. Please return it by ${shortDate(row.until_date)}.`,
          }),
        ];
        await flush(req.ctx, pending);
        return { request: requestView(req.ctx, requireRequest(req.ctx, user, row.id), user.id) };
      },
    },
    {
      method: "POST",
      path: "/api/requests/:id/return",
      async handler(req) {
        const user = me(req);
        const row = requireRequest(req.ctx, user, req.params.id);
        requireOwner(user, row);
        requireTopLevel(row);
        if (row.status !== "lent") throw new HttpError(409, row.status === "returned" ? "this request is already returned" : "this item has not been handed over");
        tx(req.ctx.db, () => {
          const now = req.ctx.now();
          run(req.ctx.db, "UPDATE requests SET status = 'returned', returned_at = ? WHERE id = ?", now, row.id);
          updateChildren(req.ctx, row.id, ["lent"], "status = 'returned', returned_at = ?", now);
        });
        const pending = [
          addNote(req.ctx, {
            userId: row.borrower_id, type: "returned", ...ref(row),
            title: "Returned",
            body: `${user.name} marked ${what(row)} as returned. Thank you!`,
          }),
        ];
        await flush(req.ctx, pending);
        return { request: requestView(req.ctx, requireRequest(req.ctx, user, row.id), user.id) };
      },
    },
    {
      method: "POST",
      path: "/api/requests/:id/remind",
      async handler(req) {
        const user = me(req);
        const row = requireRequest(req.ctx, user, req.params.id);
        requireOwner(user, row);
        const loan = row.parent_request_id ? requireRequest(req.ctx, user, row.parent_request_id) : row;
        requireOwner(user, loan);
        if (row.status !== "lent" || loan.status !== "lent") throw new HttpError(409, "this item has not been handed over");

        const today = isoDate(req.ctx.now(), req.ctx.config.tz);
        const pending: PendingPush[] = [];
        tx(req.ctx.db, () => {
          if (run(
            req.ctx.db,
            "UPDATE requests SET manual_reminded_on = ? WHERE id = ? AND status = 'lent' AND (manual_reminded_on IS NULL OR manual_reminded_on <> ?)",
            today,
            loan.id,
            today,
          ) === 0) throw new HttpError(409, "a reminder was already sent today");
          pending.push(
            addNote(req.ctx, {
              userId: loan.borrower_id,
              type: "reminder",
              ...ref(loan),
              title: "Reminder",
              body: `Please return ${row.item_name}.`,
            }),
          );
        });
        await flush(req.ctx, pending);
        return { request: requestView(req.ctx, requireRequest(req.ctx, user, loan.id), user.id) };
      },
    },
  ];
}
