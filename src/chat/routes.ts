import { requireMember } from "../access.js";
import { get } from "../db.js";
import { flush } from "../notify.js";
import { chatMembers, mentionTargets, noteMentions } from "./mentions.js";
import { checkDelete, checkEdit, checkReact, planReaction, type Refusal } from "../kit-staging/chat-room/rules.js";
import { HttpError, Reply, jsonBody, me, type Req, type Route } from "../types.js";
import { chatList } from "./list.js";
import { decorate, findMessage, hasReaction, loadOne, markDeleted, reactionsOf, setReaction, setReplyTo, updateBody } from "./room-store.js";
import type { GroupChat } from "./service.js";

const REASONS: Record<string, string> = { empty: "write a message first", too_long: "that message is too long" };

/** A rule said no: the status it chose, with the plain reason (and the kit's code when there is one). */
function refusal(no: Refusal): Reply {
  return new Reply(no.status, { error: REASONS[no.reason] ?? no.reason, reason: no.reason });
}

/**
 * The group chat routes (the kit owns none). Every one checks membership first, and answers 404 for a
 * non-member (requireMember), so nobody learns whether a group exists. The chat row is made on first use.
 * Message routes look the message up inside this group's chat only, so an id from another group is a 404.
 */
export function chatRoutes(groupChat: GroupChat): Route[] {
  const { chat } = groupChat;
  /** The signed-in member's id, after the membership check and with the chat row in place. */
  const member = (req: Req) => {
    const user = me(req);
    requireMember(req.ctx, user.id, req.params.id);
    groupChat.ensure(req.params.id);
    return user;
  };
  /** The message named in the path, inside this group's chat. */
  const target = (req: Req) => findMessage(req.ctx.db, req.params.id, req.params.message);
  /** The message a new post answers: absent is fine, a gone or foreign one is a 404. */
  const replyTarget = (req: Req, raw: unknown): string | null => {
    if (raw === undefined || raw === null) return null;
    const found = typeof raw === "string" ? findMessage(req.ctx.db, req.params.id, raw) : undefined;
    if (!found || found.deleted) throw new HttpError(404, "message not found");
    return found.id;
  };

  return [
    {
      // The Chat tab: my groups, newest message first, each with its last message and unread count.
      method: "GET",
      path: "/api/chats",
      async handler(req) {
        return { chats: await chatList(req.ctx, groupChat, me(req).id) };
      },
    },
    {
      // The thread. Opening it marks the chat read (the kit's thread() does not).
      method: "GET",
      path: "/api/groups/:id/chat",
      async handler(req) {
        const user = member(req);
        const thread = await chat.thread(req.params.id, user.id);
        await chat.markRead(req.params.id, user.id);
        return { ...thread, messages: decorate(req.ctx.db, req.params.id, thread.messages, user.id), members: chatMembers(req.ctx, req.params.id) };
      },
    },
    {
      method: "POST",
      path: "/api/groups/:id/chat",
      async handler(req) {
        const user = member(req);
        const body = jsonBody(req);
        const replyTo = replyTarget(req, body.replyTo);
        const result = await chat.post(req.params.id, { id: user.id, name: user.name }, body.text);
        if (!result.ok) return new Reply(400, { error: REASONS[result.reason], reason: result.reason });
        if (replyTo) setReplyTo(req.ctx.db, result.message.id, replyTo);
        const mentioned = mentionTargets(req.ctx, req.params.id, result.message.body, user.id);
        const group = get<{ name: string }>(req.ctx.db, "SELECT name FROM groups WHERE id = ?", req.params.id);
        const pushes = noteMentions(req.ctx, { id: req.params.id, name: group?.name ?? "" }, user.name, result.message.id, mentioned);
        groupChat.schedulePush(req.params.id, user.id, mentioned);
        await flush(req.ctx, pushes);
        return new Reply(201, { message: decorate(req.ctx.db, req.params.id, [result.message], user.id)[0] });
      },
    },
    {
      // Puts my emoji on a message or takes it off. `on` says which; without it the request flips it.
      method: "POST",
      path: "/api/groups/:id/chat/messages/:message/reactions",
      async handler(req) {
        const user = member(req);
        const { emoji, on } = jsonBody(req);
        const found = target(req);
        const no = checkReact(found, emoji);
        if (!no.ok) return refusal(no);
        const plan = planReaction(hasReaction(req.ctx.db, req.params.message, user.id, emoji as string), on);
        if (plan !== "none") setReaction(req.ctx.db, req.params.message, user.id, emoji as string, plan === "add", req.ctx.now());
        return { reactions: reactionsOf(req.ctx.db, req.params.message, user.id) };
      },
    },
    {
      // Edit my own message. The text is cleaned like a new one, and the message is marked edited.
      method: "PATCH",
      path: "/api/groups/:id/chat/messages/:message",
      async handler(req) {
        const user = member(req);
        const checked = checkEdit(target(req), user.id, jsonBody(req).text);
        if (!checked.ok) return refusal(checked);
        updateBody(req.ctx.db, req.params.message, checked.text, req.ctx.now());
        const saved = loadOne(req.ctx.db, req.params.id, req.params.message, user.id);
        return { message: saved };
      },
    },
    {
      // Delete my own message. The row stays as "Message deleted" so replies and the order do not break.
      method: "DELETE",
      path: "/api/groups/:id/chat/messages/:message",
      async handler(req) {
        const user = member(req);
        const no = checkDelete(target(req), user.id);
        if (!no.ok) return refusal(no);
        markDeleted(req.ctx.db, req.params.message, req.ctx.now());
        return { ok: true };
      },
    },
    {
      // The frontend's markRead hook: called when a poll brought new messages from others.
      method: "POST",
      path: "/api/groups/:id/chat/read",
      async handler(req) {
        const user = member(req);
        await chat.markRead(req.params.id, user.id);
        return { ok: true };
      },
    },
    {
      method: "POST",
      path: "/api/groups/:id/chat/mute",
      async handler(req) {
        const user = member(req);
        const { muted } = jsonBody(req);
        if (typeof muted !== "boolean") throw new HttpError(400, "muted must be true or false");
        await chat.setMuted(req.params.id, user.id, muted);
        return { muted };
      },
    },
  ];
}
