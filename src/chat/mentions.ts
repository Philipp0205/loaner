import { all, get } from "../db.js";
import { mentionedIds } from "../kit-staging/chat-room/rules.js";
import { addNote, type PendingPush } from "../notify.js";
import type { Ctx } from "../types.js";

export type ChatMember = { id: string; name: string };

/** The members of one group, in join order, with only what the chat needs: id and name. */
export function chatMembers(ctx: Ctx, groupId: string): ChatMember[] {
  return all<ChatMember>(
    ctx.db,
    "SELECT u.id, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.rowid",
    groupId,
  );
}

const isMuted = (ctx: Ctx, userId: string, groupId: string): boolean =>
  !!get(ctx.db, "SELECT 1 AS x FROM chat_mutes WHERE user_id = ? AND chat_id = ?", userId, groupId);

/** Who a message tags: members of this group only, never the sender. The client sends only text. */
export function mentionTargets(ctx: Ctx, groupId: string, text: string, senderId: string): string[] {
  return mentionedIds(text, chatMembers(ctx, groupId), senderId);
}

/**
 * Records one in-app alert per tagged member who has not muted the chat. The alert and push never carry
 * the message text. Returns the pushes for the caller to flush once its database work is done.
 */
export function noteMentions(ctx: Ctx, group: { id: string; name: string }, sender: string, messageId: string, ids: string[]): PendingPush[] {
  return ids
    .filter((id) => !isMuted(ctx, id, group.id))
    .map((id) =>
      addNote(ctx, {
        userId: id,
        type: "chat_mention",
        title: group.name,
        body: `${sender} mentioned you`,
        groupId: group.id,
        url: `/#/group/${group.id}/chat`,
        tag: `chat-mention:${messageId}`,
      }),
    );
}
