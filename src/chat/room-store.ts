import type { DatabaseSync } from "node:sqlite";
import type { ChatMessage } from "../app-kit/index.ts";
import { all, get, run, tx } from "../db.js";
import { quoteOf, summarizeReactions, type Quote, type ReactionSummary } from "../kit-staging/chat-room/rules.js";

/** A thread message as the reader gets it: the kit's fields plus reactions, the reply quote, edited and deleted. */
export type RoomMessage = ChatMessage & {
  reactions: ReactionSummary[];
  replyTo: Quote | null;
  editedAt: number | null;
  deleted: boolean;
};

/** The row the rules look at: who wrote it, whether it is gone, and where it lives. */
export type StoredMessage = { id: string; chatId: string; userId: string; body: string; deleted: boolean };

type Extra = { id: string; replyTo: string | null; editedAt: number | null; deletedAt: number | null };

const marks = (list: unknown[]): string => list.map(() => "?").join(", ");

/** One message of a chat by id, or undefined when it is not in that chat. The group check lives here. */
export function findMessage(db: DatabaseSync, chatId: string, id: string): StoredMessage | undefined {
  const row = get<{ id: string; chatId: string; userId: string; body: string; deletedAt: number | null }>(
    db,
    "SELECT id, chat_id AS chatId, user_id AS userId, body, deleted_at AS deletedAt FROM chat_messages WHERE id = ? AND chat_id = ?",
    id, chatId,
  );
  return row && { id: row.id, chatId: row.chatId, userId: row.userId, body: row.body, deleted: row.deletedAt != null };
}

/** Who reacted with what, for these messages. */
function reactionRows(db: DatabaseSync, ids: string[]): { messageId: string; userId: string; emoji: string }[] {
  if (!ids.length) return [];
  return all(db, `SELECT message_id AS messageId, user_id AS userId, emoji FROM chat_reactions WHERE message_id IN (${marks(ids)}) ORDER BY created_at, rowid`, ...ids);
}

type Original = { id: string; userId: string; name: string; body: string; deleted: boolean };

/** The originals that replies point at, with their author's name. Only from this chat. */
function originals(db: DatabaseSync, chatId: string, ids: string[]): Map<string, Original> {
  const found = new Map<string, Original>();
  if (!ids.length) return found;
  const rows = all<{ id: string; userId: string; name: string; body: string; deletedAt: number | null }>(
    db,
    `SELECT m.id, m.user_id AS userId, u.name, m.body, m.deleted_at AS deletedAt FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.chat_id = ? AND m.id IN (${marks(ids)})`,
    chatId, ...ids,
  );
  for (const row of rows) found.set(row.id, { id: row.id, userId: row.userId, name: row.name, body: row.body, deleted: row.deletedAt != null });
  return found;
}

/**
 * Adds reactions, the reply quote, edited and deleted to messages the kit listed. A deleted message loses
 * its text and its reactions here too, so nothing of it leaves the server whatever the row holds.
 */
export function decorate(db: DatabaseSync, chatId: string, messages: ChatMessage[], meId: string): RoomMessage[] {
  if (!messages.length) return [];
  const ids = messages.map((m) => m.id);
  const extras = new Map(all<Extra>(db, `SELECT id, reply_to AS replyTo, edited_at AS editedAt, deleted_at AS deletedAt FROM chat_messages WHERE id IN (${marks(ids)})`, ...ids).map((e) => [e.id, e]));
  const reactions = reactionRows(db, ids);
  const quoted = originals(db, chatId, [...new Set([...extras.values()].map((e) => e.replyTo).filter((id): id is string => !!id))]);
  return messages.map((message) => {
    const extra = extras.get(message.id);
    const deleted = !!extra && extra.deletedAt != null;
    const mine = reactions.filter((r) => r.messageId === message.id);
    return {
      ...message,
      body: deleted ? "" : message.body,
      reactions: deleted ? [] : summarizeReactions(mine, meId),
      replyTo: extra?.replyTo ? quoteOf(quoted.get(extra.replyTo), extra.replyTo) : null,
      editedAt: extra?.editedAt ?? null,
      deleted,
    };
  });
}

/** One full message of a chat for a reader, or undefined when it is not in that chat. */
export function loadOne(db: DatabaseSync, chatId: string, id: string, meId: string): RoomMessage | undefined {
  const row = get<ChatMessage>(
    db,
    `SELECT m.id, m.chat_id AS chatId, m.user_id AS userId, u.name AS userName, m.body, m.created_at AS createdAt
     FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.id = ? AND m.chat_id = ?`,
    id, chatId,
  );
  return row && decorate(db, chatId, [{ ...row }], meId)[0];
}

/** Points a new message at the message it answers. The caller has checked that one is in the same chat. */
export function setReplyTo(db: DatabaseSync, id: string, replyTo: string): void {
  run(db, "UPDATE chat_messages SET reply_to = ? WHERE id = ?", replyTo, id);
}

/** Puts one person's emoji on a message, or takes it off. Adding twice or removing twice changes nothing. */
export function setReaction(db: DatabaseSync, messageId: string, userId: string, emoji: string, on: boolean, at: number): void {
  if (on) run(db, "INSERT OR IGNORE INTO chat_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)", messageId, userId, emoji, at);
  else run(db, "DELETE FROM chat_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?", messageId, userId, emoji);
}

/** True when this person has this emoji on this message. */
export function hasReaction(db: DatabaseSync, messageId: string, userId: string, emoji: string): boolean {
  return !!get(db, "SELECT 1 AS x FROM chat_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?", messageId, userId, emoji);
}

/** The pills of one message, for the person asking. */
export function reactionsOf(db: DatabaseSync, messageId: string, meId: string): ReactionSummary[] {
  return summarizeReactions(reactionRows(db, [messageId]), meId);
}

/** New text for a message, stamped as edited. */
export function updateBody(db: DatabaseSync, id: string, body: string, at: number): void {
  run(db, "UPDATE chat_messages SET body = ?, edited_at = ? WHERE id = ?", body, at, id);
}

/** Marks a message deleted, empties its text and drops its reactions, in one step. The row stays so replies still point at it. */
export function markDeleted(db: DatabaseSync, id: string, at: number): void {
  tx(db, () => {
    run(db, "UPDATE chat_messages SET deleted_at = ?, body = '' WHERE id = ?", at, id);
    run(db, "DELETE FROM chat_reactions WHERE message_id = ?", id);
  });
}
