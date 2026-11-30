import { newId } from "../code.js";
import { all, get, run } from "../db.js";
import type { Ctx } from "../types.js";

export type CommentRow = { id: string; item_id: string; author_id: string; author_name: string; text: string; created_at: number };

const SELECT = `SELECT c.id, c.item_id, c.author_id, u.name AS author_name, c.text, c.created_at
  FROM item_comments c JOIN users u ON u.id = c.author_id`;

/** The API shape of one comment. `mine` lets the UI show a delete control. */
export function commentView(row: CommentRow, viewerId: string) {
  return { id: row.id, author: { id: row.author_id, name: row.author_name }, text: row.text, createdAt: row.created_at, mine: row.author_id === viewerId };
}

/** Oldest first, so a thread reads top to bottom. */
export function listComments(ctx: Ctx, itemId: string): CommentRow[] {
  return all<CommentRow>(ctx.db, `${SELECT} WHERE c.item_id = ? ORDER BY c.created_at, c.rowid`, itemId);
}

export function findComment(ctx: Ctx, id: string): CommentRow | undefined {
  return get<CommentRow>(ctx.db, `${SELECT} WHERE c.id = ?`, id);
}

export function addComment(ctx: Ctx, itemId: string, authorId: string, text: string): string {
  const id = newId();
  run(ctx.db, "INSERT INTO item_comments (id, item_id, author_id, text, created_at) VALUES (?, ?, ?, ?, ?)", id, itemId, authorId, text, ctx.now());
  return id;
}

export function removeComment(ctx: Ctx, id: string): void {
  run(ctx.db, "DELETE FROM item_comments WHERE id = ?", id);
}
