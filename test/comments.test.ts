import assert from "node:assert/strict";
import test from "node:test";
import { api, joinWith, makeGroup, makeItem, ok, signUp, withApp, type AppCtx, type Person } from "./http.js";

const VAPID = { VAPID_PUBLIC_KEY: "pub-key-for-tests", VAPID_PRIVATE_KEY: "priv-key-for-tests" };
const SUB = { endpoint: "https://push.example.test/alice", keys: { p256dh: "p256-fake", auth: "auth-fake" } };
const SECRET = "borrowing it saturday";

/** Alice owns the drill in Flat with Bob. Carol is in no group. */
async function world(app: AppCtx) {
  const alice = await signUp(app, "Alice");
  const bob = await signUp(app, "Bob");
  const carol = await signUp(app, "Carol");
  const flat = await makeGroup(app, alice, "Flat");
  await joinWith(app, bob, flat.inviteCode);
  const item = await makeItem(app, alice, [flat.id]);
  return { alice, bob, carol, item };
}

const post = (app: AppCtx, who: Person, item: string, text: unknown) => api(app, "POST", `/api/items/${item}/comments`, { token: who.token, body: { text } });
const notes = async (app: AppCtx, who: Person) => (await ok(app, "GET", "/api/notifications", { token: who.token })).notifications as { type: string; title: string; body: string; itemId: string }[];

test("comments: members list and post, oldest first, with mine flag", async () => {
  await withApp(async (app) => {
    const { alice, bob, item } = await world(app);
    assert.deepEqual((await ok(app, "GET", `/api/items/${item}/comments`, { token: bob.token })).comments, []);
    assert.equal((await post(app, bob, item, "  First  ")).status, 201);
    app.advance(1000);
    await post(app, alice, item, "Second");
    const list = (await ok(app, "GET", `/api/items/${item}/comments`, { token: bob.token })).comments;
    assert.deepEqual(list.map((c: any) => [c.text, c.author.name, c.mine]), [["First", "Bob", true], ["Second", "Alice", false]]);
  });
});

test("comments: a non-member gets 404 to list, post and delete", async () => {
  await withApp(async (app) => {
    const { bob, carol, item } = await world(app);
    const made = (await post(app, bob, item, "hi")).json.comment;
    assert.equal((await api(app, "GET", `/api/items/${item}/comments`, { token: carol.token })).status, 404);
    assert.equal((await post(app, carol, item, "hi")).status, 404);
    assert.equal((await api(app, "DELETE", `/api/comments/${made.id}`, { token: carol.token })).status, 404);
    assert.equal((await api(app, "DELETE", "/api/comments/nope", { token: bob.token })).status, 404);
  });
});

test("comments: only the author deletes (403 for others)", async () => {
  await withApp(async (app) => {
    const { alice, bob, item } = await world(app);
    const made = (await post(app, bob, item, "mine")).json.comment;
    assert.equal((await api(app, "DELETE", `/api/comments/${made.id}`, { token: alice.token })).status, 403);
    await ok(app, "DELETE", `/api/comments/${made.id}`, { token: bob.token });
    assert.deepEqual((await ok(app, "GET", `/api/items/${item}/comments`, { token: bob.token })).comments, []);
  });
});

test("comments: text is 1 to 500 characters after trimming", async () => {
  await withApp(async (app) => {
    const { bob, item } = await world(app);
    assert.equal((await post(app, bob, item, "")).status, 400);
    assert.equal((await post(app, bob, item, "   \n ")).status, 400);
    assert.equal((await post(app, bob, item, 5)).status, 400);
    assert.equal((await post(app, bob, item, "x".repeat(501))).status, 400);
    assert.equal((await post(app, bob, item, "x".repeat(500))).status, 201);
  });
});

test("comments: deleting the item removes its comments", async () => {
  await withApp(async (app) => {
    const { alice, bob, item } = await world(app);
    await post(app, bob, item, "hi");
    await ok(app, "DELETE", `/api/items/${item}`, { token: alice.token });
    assert.equal((app.db.prepare("SELECT COUNT(*) AS n FROM item_comments").get() as { n: number }).n, 0);
  });
});

test("comments: the owner is alerted by someone else's comment, without its text, and not by their own", async () => {
  await withApp(async (app) => {
    const { alice, bob, item } = await world(app);
    await ok(app, "POST", "/api/push/subscribe", { token: alice.token, body: SUB });
    const before = (await notes(app, alice)).length;
    await post(app, alice, item, "my own comment");
    assert.equal((await notes(app, alice)).length, before, "no alert for the owner's own comment");
    assert.equal(app.sent.length, 0);
    await post(app, bob, item, SECRET);
    const mine = (await notes(app, alice)).filter((n) => n.type === "item_comment");
    assert.equal(mine.length, 1);
    assert.equal(mine[0].itemId, item);
    assert.match(mine[0].body, /Bob/);
    assert.ok(!JSON.stringify(mine).includes(SECRET), "the alert has no comment text");
    assert.equal(app.sent.length, 1);
    assert.equal(app.sent[0].payload.body, "New comment");
    assert.ok(!JSON.stringify(app.sent[0].payload).includes(SECRET), "the push has no comment text");
    assert.equal(app.sent[0].payload.url, `/#/item/${item}`);
    assert.deepEqual((await notes(app, bob)).filter((n) => n.type === "item_comment"), [], "nobody else is told");
  }, { env: VAPID });
});
