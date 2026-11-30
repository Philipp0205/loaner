import { newId } from "../code.js";
import { all, get, run, tx } from "../db.js";
import { addNote, type PendingPush } from "../notify.js";
import { HttpError, type Ctx } from "../types.js";

type WantedRow = {
  id: string;
  group_id: string;
  author_id: string;
  author_name: string;
  text: string;
  created_at: number;
  closed_at: number | null;
};

const SELECT = `SELECT w.id, w.group_id, w.author_id, u.name AS author_name, w.text, w.created_at, w.closed_at
  FROM wanted_requests w JOIN users u ON u.id = w.author_id`;

export type Reply = { userId: string; name: string; createdAt: number };

/** What the API returns. Only the author gets the list of who replied. Everyone gets whether they did. */
export type WantedView = {
  id: string;
  groupId: string;
  text: string;
  createdAt: number;
  closedAt: number | null;
  author: { id: string; name: string };
  mine: boolean;
  replied: boolean;
  replyCount: number;
  replies: Reply[];
};

function replies(ctx: Ctx, id: string): Reply[] {
  return all<{ user_id: string; name: string; created_at: number }>(
    ctx.db,
    `SELECT r.user_id, u.name, r.created_at FROM wanted_replies r JOIN users u ON u.id = r.user_id
     WHERE r.request_id = ? ORDER BY r.created_at, r.user_id`,
    id,
  ).map((row) => ({ userId: row.user_id, name: row.name, createdAt: row.created_at }));
}

function view(ctx: Ctx, row: WantedRow, viewerId: string): WantedView {
  const list = replies(ctx, row.id);
  const mine = row.author_id === viewerId;
  return {
    id: row.id,
    groupId: row.group_id,
    text: row.text,
    createdAt: row.created_at,
    closedAt: row.closed_at,
    author: { id: row.author_id, name: row.author_name },
    mine,
    replied: list.some((entry) => entry.userId === viewerId),
    replyCount: list.length,
    replies: mine ? list : [],
  };
}

/** The request, or undefined. The caller checks membership of row.group_id before showing it. */
export function findWanted(ctx: Ctx, id: string): WantedRow | undefined {
  return get<WantedRow>(ctx.db, `${SELECT} WHERE w.id = ?`, id);
}

export function postWanted(ctx: Ctx, groupId: string, authorId: string, text: string): string {
  const id = newId();
  run(ctx.db, "INSERT INTO wanted_requests (id, group_id, author_id, text, created_at) VALUES (?, ?, ?, ?, ?)", id, groupId, authorId, text, ctx.now());
  return id;
}

/** Open requests of one group, newest first. */
export function listOpen(ctx: Ctx, groupId: string, viewerId: string): WantedView[] {
  const rows = all<WantedRow>(ctx.db, `${SELECT} WHERE w.group_id = ? AND w.closed_at IS NULL ORDER BY w.created_at DESC, w.id DESC`, groupId);
  return rows.map((row) => view(ctx, row, viewerId));
}

export function wantedView(ctx: Ctx, id: string, viewerId: string): WantedView {
  const row = findWanted(ctx, id);
  if (!row) throw new HttpError(404, "not found");
  return view(ctx, row, viewerId);
}

const snippet = (text: string): string => ([...text].length > 60 ? `${[...text].slice(0, 59).join("")}...` : text);

/**
 * "I have it". Not the author, once per person, open requests only. Tells the author, and only the author.
 * Returns the push for the caller to flush.
 */
export function replyHave(ctx: Ctx, row: WantedRow, user: { id: string; name: string }): PendingPush {
  if (row.author_id === user.id) throw new HttpError(403, "that is your own request");
  return tx(ctx.db, () => {
    const current = findWanted(ctx, row.id);
    if (!current) throw new HttpError(404, "not found");
    if (current.closed_at !== null) throw new HttpError(409, "this request is closed");
    const changed = run(ctx.db, "INSERT OR IGNORE INTO wanted_replies (request_id, user_id, created_at) VALUES (?, ?, ?)", row.id, user.id, ctx.now());
    if (!changed) throw new HttpError(409, "you already replied");
    return addNote(ctx, {
      userId: row.author_id,
      type: "wanted_reply",
      wantedId: row.id,
      title: "Someone has it",
      body: `${user.name} has it: "${snippet(row.text)}"`,
      tag: `wanted:${row.id}`,
      url: `/#/wanted/${row.id}`,
    });
  });
}

/** Closes the request. Closing twice is fine. */
export function closeWanted(ctx: Ctx, id: string): void {
  run(ctx.db, "UPDATE wanted_requests SET closed_at = ? WHERE id = ? AND closed_at IS NULL", ctx.now(), id);
}
