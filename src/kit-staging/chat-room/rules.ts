/*
 * Chat room rules: the storage-agnostic part of a group chat (reactions, replies, edit and delete).
 * No database, no HTTP and no imports from the app, only the kit's cleanChatText. An app keeps the SQL
 * and calls these functions to decide what is allowed.
 */
import { CHAT_TEXT_MAX, cleanChatText } from "../../app-kit/chat.ts";

/** The quick reactions, in the order the bar and the pills show them. Nothing else is accepted. */
export const CHAT_ROOM_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥", "😍"] as const;

/** A quote or reply preview is cut to this many characters. */
export const QUOTE_MAX = 120;

/** One reaction summed up for one viewer. */
export type ReactionSummary = { emoji: string; count: number; mine: boolean };

/** The original of a reply, as the reader sees it. A deleted original keeps its id but loses author and text. */
export type Quote = { id: string; userId: string; name: string; snippet: string; deleted: boolean };

/** Why a rule said no. The HTTP layer maps `status` straight onto the answer. */
export type Refusal = { ok: false; status: 400 | 403 | 404; reason: string };

/** True when the emoji is one of the seven quick reactions. */
export function isAllowedReaction(emoji: unknown): emoji is (typeof CHAT_ROOM_REACTIONS)[number] {
  return typeof emoji === "string" && (CHAT_ROOM_REACTIONS as readonly string[]).includes(emoji);
}

/**
 * What a reaction request should do. `on` is the state the person wants (true adds, false removes);
 * without it the request flips what is there. Asking for the state already in place does nothing, so a
 * retried request cannot undo itself.
 */
export function planReaction(has: boolean, on: unknown): "add" | "remove" | "none" {
  const want = typeof on === "boolean" ? on : !has;
  if (want === has) return "none";
  return want ? "add" : "remove";
}

/** Sums raw (user, emoji) rows into pills: quick order first, mine flagged. An emoji nobody used is absent. */
export function summarizeReactions(rows: { userId: string; emoji: string }[], meId: string): ReactionSummary[] {
  const found = new Map<string, ReactionSummary>();
  for (const row of rows) {
    const item = found.get(row.emoji) ?? { emoji: row.emoji, count: 0, mine: false };
    item.count += 1;
    item.mine = item.mine || row.userId === meId;
    found.set(row.emoji, item);
  }
  const rank = (emoji: string): number => {
    const at = (CHAT_ROOM_REACTIONS as readonly string[]).indexOf(emoji);
    return at < 0 ? CHAT_ROOM_REACTIONS.length : at;
  };
  return [...found.values()].sort((a, b) => rank(a.emoji) - rank(b.emoji));
}

/** One line of a message: whitespace collapsed, cut with three dots. Used for quotes. */
export function snippetOf(text: string, max: number = QUOTE_MAX): string {
  const line = text.replace(/\s+/g, " ").trim();
  const chars = [...line];
  return chars.length > max ? `${chars.slice(0, max - 3).join("").trimEnd()}...` : line;
}

/** The quote of a reply's original. A missing original is treated as deleted, so nothing leaks. */
export function quoteOf(original: { id: string; userId: string; name: string; body: string; deleted: boolean } | undefined, id: string): Quote {
  if (!original || original.deleted) return { id, userId: "", name: "", snippet: "", deleted: true };
  return { id: original.id, userId: original.userId, name: original.name, snippet: snippetOf(original.body), deleted: false };
}

/** One @Name found in a text: `start` is the index of the @, `end` is after the name, `name` is the member's own spelling. */
export type MentionHit = { start: number; end: number; name: string };

const WORD_CHAR = /[\p{L}\p{N}_]/u;

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && WORD_CHAR.test(char);
}

/** The name at `at` after an @, longest first, case-insensitive, and not followed by a word character. */
function nameAt(text: string, at: number, sorted: string[]): string | null {
  for (const name of sorted) {
    const end = at + name.length;
    if (text.slice(at, end).toLowerCase() !== name.toLowerCase()) continue;
    if (!isWordChar(text[end])) return name;
  }
  return null;
}

/**
 * The @Names of `names` in a text. An @ counts at the start or after a non-word character (so an email
 * address is not a mention). The longest name wins, a name must end at a non-word character, and the
 * matching ignores case. Hits come in text order and never overlap.
 */
export function findMentions(text: string, names: string[]): MentionHit[] {
  const sorted = [...new Set(names.filter((name) => typeof name === "string" && name !== ""))].sort((a, b) => b.length - a.length);
  const hits: MentionHit[] = [];
  let i = 0;
  while (i < text.length) {
    const name = text[i] === "@" && !isWordChar(text[i - 1]) ? nameAt(text, i + 1, sorted) : null;
    if (name === null) {
      i += 1;
      continue;
    }
    hits.push({ start: i, end: i + 1 + name.length, name });
    i += 1 + name.length;
  }
  return hits;
}

/**
 * The ids of the members a text names, for the app to notify. The sender is left out, each id appears once,
 * in member order, and only members passed in can be returned. The kit sends nothing itself.
 */
export function mentionedIds(text: string, members: { id: string; name: string }[], senderId: string): string[] {
  const named = new Set(findMentions(text, members.map((member) => member.name)).map((hit) => hit.name.toLowerCase()));
  const out: string[] = [];
  for (const member of members) {
    if (member.id !== senderId && named.has(member.name.toLowerCase()) && !out.includes(member.id)) out.push(member.id);
  }
  return out;
}

type Owned = { userId: string; deleted: boolean };

/** Only the author may change a message, and only while it is not deleted. A gone message is a 404. */
function authorOnly(message: Owned | undefined, actorId: string): Refusal | null {
  if (!message || message.deleted) return { ok: false, status: 404, reason: "message not found" };
  if (message.userId !== actorId) return { ok: false, status: 403, reason: "only the author can change a message" };
  return null;
}

/** The edit rule: author only, not deleted, new text cleaned like a new message. */
export function checkEdit(message: Owned | undefined, actorId: string, raw: unknown, max: number = CHAT_TEXT_MAX): { ok: true; text: string } | Refusal {
  const refused = authorOnly(message, actorId);
  if (refused) return refused;
  const cleaned = cleanChatText(raw, max);
  if (!cleaned.ok) return { ok: false, status: 400, reason: cleaned.reason };
  return { ok: true, text: cleaned.text };
}

/** The delete rule: author only, and not twice. */
export function checkDelete(message: Owned | undefined, actorId: string): { ok: true } | Refusal {
  return authorOnly(message, actorId) ?? { ok: true };
}

/** Reactions need a live message. Deleted or missing is a 404. */
export function checkReact(message: Owned | undefined, emoji: unknown): { ok: true } | Refusal {
  if (!message || message.deleted) return { ok: false, status: 404, reason: "message not found" };
  if (!isAllowedReaction(emoji)) return { ok: false, status: 400, reason: "that reaction is not allowed" };
  return { ok: true };
}
