import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { CHAT_SQLITE_SCHEMA, type ChatMessage } from "../src/app-kit/index.ts";
import { migrateChat } from "../src/chat/schema.js";
import { decorate, markDeleted, setReaction, setReplyTo, updateBody } from "../src/chat/room-store.js";
import { sqliteChatStore } from "../src/chat/store.js";
import { openDb } from "../src/db.js";
import { api, joinWith, makeGroup, ok, signUp, withApp, type AppCtx, type Person } from "./http.js";

const chatPath = (group: string, tail = "") => `/api/groups/${group}/chat${tail}`;
const msgPath = (group: string, id: string, tail = "") => chatPath(group, `/messages/${id}${tail}`);
const say = async (app: AppCtx, who: Person, group: string, text: string, replyTo?: string) =>
  (await ok(app, "POST", chatPath(group), { token: who.token, status: 201, body: replyTo ? { text, replyTo } : { text } })).message;
const thread = async (app: AppCtx, who: Person, group: string) => (await ok(app, "GET", chatPath(group), { token: who.token })).messages as any[];
const react = (app: AppCtx, who: Person, group: string, id: string, body: unknown) => api(app, "POST", msgPath(group, id, "/reactions"), { token: who.token, body });

async function flat(app: AppCtx) {
  const alice = await signUp(app, "Alice");
  const bob = await signUp(app, "Bob");
  const group = await makeGroup(app, alice, "Flat");
  await joinWith(app, bob, group.inviteCode);
  return { alice, bob, group };
}

// ---------- the migration ----------

/** A database shaped like the kit's plain chat schema, before replies, edits, deletes and reactions. */
function oldShapedDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("CREATE TABLE users (id TEXT PRIMARY KEY); CREATE TABLE groups (id TEXT PRIMARY KEY);");
  db.exec(CHAT_SQLITE_SCHEMA);
  db.exec("INSERT INTO users (id) VALUES ('u1'), ('u2'); INSERT INTO groups (id) VALUES ('g1')");
  db.prepare("INSERT INTO chats (id, created_at) VALUES ('g1', 1)").run();
  const insert = db.prepare("INSERT INTO chat_messages (id, chat_id, user_id, body, created_at) VALUES (?, 'g1', ?, ?, ?)");
  insert.run("m1", "u1", "first", 10);
  insert.run("m2", "u2", "second", 20);
  db.prepare("INSERT INTO chat_reads (user_id, chat_id, read_at) VALUES ('u1', 'g1', 15)").run();
  db.prepare("INSERT INTO chat_mutes (user_id, chat_id) VALUES ('u2', 'g1')").run();
  return db;
}

const columnsOf = (db: DatabaseSync, table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
const count = (db: DatabaseSync, table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

test("chat room migration: an old-shaped database gets the new columns and table, loses nothing, and migrating twice is fine", () => {
  const db = oldShapedDb();
  assert.ok(!columnsOf(db, "chat_messages").includes("reply_to"));
  migrateChat(db);
  migrateChat(db);
  const columns = columnsOf(db, "chat_messages");
  for (const name of ["reply_to", "edited_at", "deleted_at"]) assert.ok(columns.includes(name), name);
  assert.equal(columns.filter((c) => c === "reply_to").length, 1, "added once");
  assert.deepEqual(columnsOf(db, "chat_reactions"), ["message_id", "user_id", "emoji", "created_at"]);
  const rows = db.prepare("SELECT id, user_id, body, created_at, reply_to, edited_at, deleted_at FROM chat_messages ORDER BY id").all();
  assert.deepEqual(rows.map((r) => ({ ...r })), [
    { id: "m1", user_id: "u1", body: "first", created_at: 10, reply_to: null, edited_at: null, deleted_at: null },
    { id: "m2", user_id: "u2", body: "second", created_at: 20, reply_to: null, edited_at: null, deleted_at: null },
  ]);
  assert.equal(count(db, "chats"), 1);
  assert.equal(count(db, "chat_reads"), 1);
  assert.equal(count(db, "chat_mutes"), 1);
  db.close();
});

test("chat room migration: reactions are kept across a second run and go with their message or user", () => {
  const db = oldShapedDb();
  migrateChat(db);
  setReaction(db, "m1", "u2", "👍", true, 30);
  setReaction(db, "m1", "u1", "👍", true, 31);
  migrateChat(db);
  assert.equal(count(db, "chat_reactions"), 2, "the second run keeps them");
  assert.throws(() => db.prepare("INSERT INTO chat_reactions (message_id, user_id, emoji, created_at) VALUES ('m1', 'u1', '👍', 1)").run(), /UNIQUE|PRIMARY/, "one row per message, user and emoji");
  db.prepare("DELETE FROM chat_messages WHERE id = 'm1'").run();
  assert.equal(count(db, "chat_reactions"), 0, "deleting a message row removes its reactions");
  db.close();
});

test("chat room migration: a fresh database already has the room columns, and a user delete removes their reactions", () => {
  const db = openDb(":memory:");
  for (const name of ["reply_to", "edited_at", "deleted_at"]) assert.ok(columnsOf(db, "chat_messages").includes(name), name);
  const user = db.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES (?, ?, ?, 1)");
  user.run("u1", "Ann", "h1");
  user.run("u2", "Ben", "h2");
  db.prepare("INSERT INTO groups (id, name, invite_code, created_by, created_at) VALUES ('g1', 'Flat', 'C1', 'u1', 1)").run();
  db.prepare("INSERT INTO chats (id, created_at, group_id) VALUES ('g1', 1, 'g1')").run();
  sqliteChatStore(db).insertMessage({ id: "m1", chatId: "g1", userId: "u1", body: "hi", createdAt: 2 });
  setReaction(db, "m1", "u2", "🔥", true, 3);
  db.prepare("DELETE FROM users WHERE id = 'u2'").run();
  assert.equal(count(db, "chat_reactions"), 0);
  assert.equal(count(db, "chat_messages"), 1, "the message stays");
  db.close();
});

// ---------- the store ----------

test("chat room store: decorate adds reactions per viewer, the reply quote, edited and deleted, and blanks a deleted message", () => {
  const db = openDb(":memory:");
  const user = db.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES (?, ?, ?, 1)");
  user.run("u1", "Ann", "h1");
  user.run("u2", "Ben", "h2");
  db.prepare("INSERT INTO groups (id, name, invite_code, created_by, created_at) VALUES ('g1', 'Flat', 'C1', 'u1', 1)").run();
  db.prepare("INSERT INTO chats (id, created_at, group_id) VALUES ('g1', 1, 'g1')").run();
  const store = sqliteChatStore(db);
  store.insertMessage({ id: "m1", chatId: "g1", userId: "u1", body: "drill?", createdAt: 10 });
  store.insertMessage({ id: "m2", chatId: "g1", userId: "u2", body: "yes", createdAt: 20 });
  setReplyTo(db, "m2", "m1");
  setReaction(db, "m1", "u2", "👍", true, 21);
  setReaction(db, "m1", "u1", "👍", true, 22);
  updateBody(db, "m2", "yes, here", 30);
  const list = () => store.listMessages("g1", 10) as ChatMessage[];
  const forAnn = decorate(db, "g1", list(), "u1");
  assert.deepEqual(forAnn[0].reactions, [{ emoji: "👍", count: 2, mine: true }]);
  assert.deepEqual(decorate(db, "g1", list(), "u2")[0].reactions, [{ emoji: "👍", count: 2, mine: true }]);
  assert.deepEqual(forAnn[1].replyTo, { id: "m1", userId: "u1", name: "Ann", snippet: "drill?", deleted: false });
  assert.equal(forAnn[1].editedAt, 30);
  assert.equal(forAnn[1].body, "yes, here");
  markDeleted(db, "m1", 40);
  const after = decorate(db, "g1", list(), "u1");
  assert.equal(after[0].deleted, true);
  assert.equal(after[0].body, "");
  assert.deepEqual(after[0].reactions, []);
  assert.equal(count(db, "chat_reactions"), 0);
  assert.deepEqual(after[1].replyTo, { id: "m1", userId: "", name: "", snippet: "", deleted: true }, "a reply to a deleted message loses the quote text");
  db.close();
});

// ---------- the routes ----------

test("chat room routes: a reaction toggles, counts add up per person, and mine is per viewer", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const m = await say(app, alice, group.id, "Who has a drill?");
    const first = await react(app, bob, group.id, m.id, { emoji: "👍" });
    assert.equal(first.status, 200);
    assert.deepEqual(first.json.reactions, [{ emoji: "👍", count: 1, mine: true }]);
    const second = await react(app, alice, group.id, m.id, { emoji: "👍", on: true });
    assert.deepEqual(second.json.reactions, [{ emoji: "👍", count: 2, mine: true }]);
    await react(app, alice, group.id, m.id, { emoji: "🔥" });
    assert.deepEqual((await thread(app, bob, group.id))[0].reactions, [{ emoji: "👍", count: 2, mine: true }, { emoji: "🔥", count: 1, mine: false }]);
    assert.deepEqual((await react(app, alice, group.id, m.id, { emoji: "👍", on: true })).json.reactions[0], { emoji: "👍", count: 2, mine: true }, "asking for the state already there changes nothing");
    assert.deepEqual((await react(app, bob, group.id, m.id, { emoji: "👍" })).json.reactions, [{ emoji: "👍", count: 1, mine: false }, { emoji: "🔥", count: 1, mine: false }], "a second tap removes mine");
    assert.deepEqual((await react(app, alice, group.id, m.id, { emoji: "👍", on: false })).json.reactions, [{ emoji: "🔥", count: 1, mine: true }]);
    assert.equal((await react(app, alice, group.id, m.id, { emoji: "📌" })).status, 400, "only the seven emoji");
    assert.equal((await react(app, alice, group.id, m.id, {})).status, 400);
    assert.equal((await react(app, alice, group.id, "no-such-message", { emoji: "👍" })).status, 404);
  });
});

test("chat room routes: reactions, edits, deletes and replies stay inside the group and its members", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const other = await makeGroup(app, alice, "Club");
    const mallory = await signUp(app, "Mallory");
    const m = await say(app, alice, group.id, "private");
    const attempts: [string, string, unknown?][] = [
      ["POST", msgPath(group.id, m.id, "/reactions"), { emoji: "👍" }],
      ["PATCH", msgPath(group.id, m.id), { text: "hacked" }],
      ["DELETE", msgPath(group.id, m.id)],
    ];
    for (const [method, path, body] of attempts) {
      const res = await api(app, method, path, { token: mallory.token, body });
      assert.equal(res.status, 404, `non-member ${method}`);
      const missing = await api(app, method, path.replace(group.id, "no-such-group"), { token: mallory.token, body });
      assert.deepEqual(res.json, missing.json, "the same answer whether or not the group exists");
      const wrong = await api(app, method, path.replace(group.id, other.id), { token: alice.token, body });
      assert.equal(wrong.status, 404, `${method} through another group of mine`);
    }
    assert.equal((await api(app, "POST", chatPath(other.id), { token: alice.token, body: { text: "x", replyTo: m.id } })).status, 404, "a reply cannot point into another group");
    assert.equal((await api(app, "POST", chatPath(group.id), { token: bob.token, body: { text: "x", replyTo: 42 } })).status, 404);
    assert.equal((await api(app, "POST", msgPath(group.id, m.id, "/reactions"), { body: { emoji: "👍" } })).status, 401);
    const stored = (await thread(app, alice, group.id))[0];
    assert.equal(stored.body, "private");
    assert.deepEqual(stored.reactions, []);
    assert.equal(stored.deleted, false);
  });
});

test("chat room routes: only the author edits or deletes, and edit marks the message edited", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const m = await say(app, alice, group.id, "Original");
    assert.equal((await api(app, "PATCH", msgPath(group.id, m.id), { token: bob.token, body: { text: "mine now" } })).status, 403);
    assert.equal((await api(app, "DELETE", msgPath(group.id, m.id), { token: bob.token })).status, 403);
    assert.equal((await thread(app, bob, group.id))[0].body, "Original", "nothing changed");
    app.advance(5000);
    const edited = await ok(app, "PATCH", msgPath(group.id, m.id), { token: alice.token, body: { text: "  Better text\r\n" } });
    assert.equal(edited.message.body, "Better text");
    assert.equal(edited.message.editedAt, app.ctx.now());
    assert.equal(edited.message.userName, "Alice");
    assert.equal((await thread(app, bob, group.id))[0].editedAt, app.ctx.now());
    const empty = await api(app, "PATCH", msgPath(group.id, m.id), { token: alice.token, body: { text: "  " } });
    assert.equal(empty.status, 400);
    assert.equal(empty.json.reason, "empty");
    assert.equal((await api(app, "PATCH", msgPath(group.id, m.id), { token: alice.token, body: { text: "x".repeat(1001) } })).json.reason, "too_long");
    assert.equal((await thread(app, alice, group.id))[0].body, "Better text");
  });
});

test("chat room routes: delete leaves a deleted message in place with no text, and it cannot be changed again", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const m = await say(app, alice, group.id, "Oops, wrong chat");
    await react(app, bob, group.id, m.id, { emoji: "👍" });
    const after = await say(app, bob, group.id, "next");
    assert.deepEqual(await ok(app, "DELETE", msgPath(group.id, m.id), { token: alice.token }), { ok: true });
    const list = await thread(app, bob, group.id);
    assert.equal(list.length, 2, "it stays in place");
    assert.deepEqual([list[0].id, list[0].deleted, list[0].body, list[0].reactions], [m.id, true, "", []]);
    assert.equal(list[1].id, after.id);
    assert.equal((await api(app, "DELETE", msgPath(group.id, m.id), { token: alice.token })).status, 404, "not twice");
    assert.equal((await api(app, "PATCH", msgPath(group.id, m.id), { token: alice.token, body: { text: "back" } })).status, 404);
    assert.equal((await react(app, bob, group.id, m.id, { emoji: "👍" })).status, 404);
    assert.equal((await api(app, "POST", chatPath(group.id), { token: bob.token, body: { text: "re", replyTo: m.id } })).status, 404, "no reply to a deleted message");
    assert.equal(app.db.prepare("SELECT body FROM chat_messages WHERE id = ?").get(m.id)!.body, "", "the text is gone from the row too");
  });
});

test("chat room routes: a reply carries the quote of the original, and the quote loses its text when the original is deleted", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const original = await say(app, alice, group.id, "Who has a   drill\nfor Saturday?");
    const reply = await say(app, bob, group.id, "I do", original.id);
    assert.deepEqual(reply.replyTo, { id: original.id, userId: alice.id, name: "Alice", snippet: "Who has a drill for Saturday?", deleted: false });
    assert.deepEqual((await thread(app, alice, group.id))[1].replyTo, reply.replyTo);
    assert.equal((await thread(app, alice, group.id))[0].replyTo, null);
    await ok(app, "DELETE", msgPath(group.id, original.id), { token: alice.token });
    assert.deepEqual((await thread(app, bob, group.id))[1].replyTo, { id: original.id, userId: "", name: "", snippet: "", deleted: true });
  });
});

test("chat room routes: reactions, edits and deletes send no push, and a deleted message is not unread", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const m = await say(app, alice, group.id, "hello");
    await app.chat.flush(true);
    const pending = app.chat.pending();
    app.advance(1000);
    await react(app, bob, group.id, m.id, { emoji: "👍" });
    await ok(app, "PATCH", msgPath(group.id, m.id), { token: alice.token, body: { text: "hello again" } });
    assert.equal(app.chat.pending(), pending, "nothing was queued");
    const unread = async () => (await ok(app, "GET", "/api/groups", { token: bob.token })).groups[0].unreadChat;
    assert.equal(await unread(), 1);
    await ok(app, "DELETE", msgPath(group.id, m.id), { token: alice.token });
    assert.equal(await unread(), 0, "a deleted message does not count");
  });
});
