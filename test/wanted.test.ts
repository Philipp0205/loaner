import assert from "node:assert/strict";
import test from "node:test";
import { api, joinWith, makeGroup, ok, signUp, withApp, type AppCtx, type Person } from "./http.js";

const VAPID = { VAPID_PUBLIC_KEY: "pub-key-for-tests", VAPID_PRIVATE_KEY: "priv-key-for-tests" };
const sub = (name: string) => ({ endpoint: `https://push.example.test/${name}`, keys: { p256dh: "p256-fake", auth: "auth-fake" } });

const post = (app: AppCtx, who: Person, group: string, text: unknown) =>
  api(app, "POST", `/api/groups/${group}/wanted`, { token: who.token, body: { text } });
const list = (app: AppCtx, who: Person, group: string) => api(app, "GET", `/api/groups/${group}/wanted`, { token: who.token });
const have = (app: AppCtx, who: Person, id: string) => api(app, "POST", `/api/wanted/${id}/reply`, { token: who.token });
const close = (app: AppCtx, who: Person, id: string) => api(app, "POST", `/api/wanted/${id}/close`, { token: who.token });

/** Alice makes "Flat", Bob joins, Cara is in no group. */
async function flat(app: AppCtx) {
  const alice = await signUp(app, "Alice");
  const bob = await signUp(app, "Bob");
  const cara = await signUp(app, "Cara");
  const group = await makeGroup(app, alice, "Flat");
  await joinWith(app, bob, group.inviteCode);
  return { alice, bob, cara, group };
}

test("wanted: a member posts, the text is trimmed, and it is listed", async () => {
  await withApp(async (app) => {
    const { alice, group } = await flat(app);
    const res = await post(app, alice, group.id, "  a tile   cutter  ");
    assert.equal(res.status, 201);
    assert.equal(res.json.wanted.text, "a tile cutter");
    assert.equal(res.json.wanted.mine, true);
    const listed = await list(app, alice, group.id);
    assert.deepEqual(listed.json.wanted.map((w: any) => w.text), ["a tile cutter"]);
  });
});

test("wanted: text must be 1 to 200 characters", async () => {
  await withApp(async (app) => {
    const { alice, group } = await flat(app);
    for (const bad of ["", "   ", "x".repeat(201), 5, null, undefined]) {
      assert.equal((await post(app, alice, group.id, bad)).status, 400, String(bad));
    }
    assert.equal((await post(app, alice, group.id, "x".repeat(200))).status, 201);
  });
});

test("wanted: the list is newest first, open only, and only for members of that group", async () => {
  await withApp(async (app) => {
    const { alice, bob, cara, group } = await flat(app);
    const other = await makeGroup(app, cara, "Club");
    const first = (await post(app, alice, group.id, "first")).json.wanted.id;
    app.advance(1000);
    await post(app, bob, group.id, "second");
    app.advance(1000);
    const third = (await post(app, alice, group.id, "third")).json.wanted.id;
    await post(app, cara, other.id, "club thing");
    assert.equal((await close(app, alice, third)).status, 200);
    assert.deepEqual((await list(app, bob, group.id)).json.wanted.map((w: any) => w.text), ["second", "first"]);
    assert.equal(first.length > 0, true);
    // A non-member learns nothing: the same 404 whether the group exists or not.
    assert.equal((await list(app, cara, group.id)).status, 404);
    assert.equal((await list(app, cara, "nope")).status, 404);
    assert.equal((await post(app, cara, group.id, "sneaky")).status, 404);
    assert.deepEqual((await list(app, cara, other.id)).json.wanted.map((w: any) => w.text), ["club thing"]);
  });
});

test("wanted: I have it works once, not for the author, not when closed, not for a non-member", async () => {
  await withApp(async (app) => {
    const { alice, bob, cara, group } = await flat(app);
    const id = (await post(app, alice, group.id, "a ladder")).json.wanted.id;
    assert.equal((await have(app, alice, id)).status, 403, "not the author");
    assert.equal((await have(app, cara, id)).status, 404, "not a member");
    assert.equal((await api(app, "POST", "/api/wanted/missing/reply", { token: cara.token })).status, 404);
    assert.equal((await have(app, bob, id)).status, 201);
    assert.equal((await have(app, bob, id)).status, 409, "once only");
    const count = app.db.prepare("SELECT COUNT(*) AS n FROM wanted_replies WHERE request_id = ?").get(id) as { n: number };
    assert.equal(count.n, 1);
    await close(app, alice, id);
    const joined = await signUp(app, "Dan");
    await joinWith(app, joined, group.inviteCode);
    assert.equal((await have(app, joined, id)).status, 409, "closed rejects");
  });
});

test("wanted: only the author sees who replied", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const id = (await post(app, alice, group.id, "a ladder")).json.wanted.id;
    const reply = await have(app, bob, id);
    assert.equal(reply.json.wanted.replied, true);
    assert.deepEqual(reply.json.wanted.replies, []);
    const author = (await ok(app, "GET", `/api/wanted/${id}`, { token: alice.token })).wanted;
    assert.deepEqual(author.replies.map((r: any) => r.name), ["Bob"]);
  });
});

test("wanted: only the author can close, and a closed request leaves the open list", async () => {
  await withApp(async (app) => {
    const { alice, bob, cara, group } = await flat(app);
    const id = (await post(app, alice, group.id, "a ladder")).json.wanted.id;
    assert.equal((await close(app, bob, id)).status, 403);
    assert.equal((await close(app, cara, id)).status, 404);
    const closed = await close(app, alice, id);
    assert.equal(closed.status, 200);
    assert.notEqual(closed.json.wanted.closedAt, null);
    assert.deepEqual((await list(app, alice, group.id)).json.wanted, []);
    assert.equal((await close(app, alice, id)).status, 200, "closing twice is fine");
  });
});

test("wanted: the author gets an alert and a push, nobody else does, and posting tells no one", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    await ok(app, "POST", "/api/push/subscribe", { token: alice.token, body: sub("alice") });
    await ok(app, "POST", "/api/push/subscribe", { token: bob.token, body: sub("bob") });
    const id = (await post(app, alice, group.id, "a ladder")).json.wanted.id;
    assert.equal((await ok(app, "GET", "/api/notifications", { token: bob.token })).notifications.length, 0, "no alert on post");
    assert.equal(app.sent.length, 0);
    await have(app, bob, id);
    const notes = (await ok(app, "GET", "/api/notifications", { token: alice.token })).notifications;
    assert.equal(notes.length, 1);
    assert.equal(notes[0].type, "wanted_reply");
    assert.equal(notes[0].wantedId, id);
    assert.equal(notes[0].requestId, null);
    assert.match(notes[0].body, /Bob has it/);
    assert.match(notes[0].body, /a ladder/);
    assert.equal((await ok(app, "GET", "/api/notifications", { token: bob.token })).notifications.length, 0);
    assert.deepEqual(app.sent.map((s) => s.endpoint), ["https://push.example.test/alice"]);
    assert.equal(app.sent[0].payload.url, `/#/wanted/${id}`);
  }, { env: VAPID });
});

test("wanted: deleting the group removes its requests and replies", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const id = (await post(app, alice, group.id, "a ladder")).json.wanted.id;
    await have(app, bob, id);
    app.db.prepare("DELETE FROM groups WHERE id = ?").run(group.id);
    for (const table of ["wanted_requests", "wanted_replies"]) {
      assert.equal((app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n, 0, table);
    }
  });
});
