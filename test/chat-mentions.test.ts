import assert from "node:assert/strict";
import test from "node:test";
import { api, joinWith, makeGroup, ok, signUp, withApp, type AppCtx, type Person } from "./http.js";

const VAPID = { VAPID_PUBLIC_KEY: "pub-key-for-tests", VAPID_PRIVATE_KEY: "priv-key-for-tests" };
const chatPath = (group: string) => `/api/groups/${group}/chat`;
const say = (app: AppCtx, who: Person, group: string, text: string) => api(app, "POST", chatPath(group), { token: who.token, body: { text } });
const notes = async (app: AppCtx, who: Person) => (await ok(app, "GET", "/api/notifications", { token: who.token })).notifications as any[];
const mentions = async (app: AppCtx, who: Person) => (await notes(app, who)).filter((n) => n.type === "chat_mention");

/** Alice makes "Flat"; Bob and Cara join, in that order. */
async function flat(app: AppCtx) {
  const alice = await signUp(app, "Alice");
  const bob = await signUp(app, "Bob");
  const cara = await signUp(app, "Cara");
  const group = await makeGroup(app, alice, "Flat");
  await joinWith(app, bob, group.inviteCode);
  await joinWith(app, cara, group.inviteCode);
  return { alice, bob, cara, group };
}

test("mentions: the thread returns members in join order with only id and name", async () => {
  await withApp(async (app) => {
    const { alice, bob, cara, group } = await flat(app);
    const thread = await ok(app, "GET", chatPath(group.id), { token: bob.token });
    assert.deepEqual(thread.members, [
      { id: alice.id, name: "Alice" },
      { id: bob.id, name: "Bob" },
      { id: cara.id, name: "Cara" },
    ]);
  });
});

test("mentions: @Name makes one alert for that member, with the group id and no message text", async () => {
  await withApp(async (app) => {
    const { alice, bob, cara, group } = await flat(app);
    assert.equal((await say(app, alice, group.id, "@Bob the secret is hunter2")).status, 201);
    const found = await mentions(app, bob);
    assert.equal(found.length, 1);
    assert.equal(found[0].title, "Flat");
    assert.equal(found[0].body, "Alice mentioned you");
    assert.equal(found[0].groupId, group.id);
    assert.ok(!JSON.stringify(found[0]).includes("hunter2"));
    assert.equal((await mentions(app, alice)).length, 0);
    assert.equal((await mentions(app, cara)).length, 0);
  });
});

test("mentions: the sender, an unknown name and a user in another group get nothing", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    const dana = await signUp(app, "Dana");
    await makeGroup(app, dana, "Elsewhere");
    await say(app, alice, group.id, "@Alice talking to myself");
    await say(app, alice, group.id, "@Zed are you there");
    await say(app, alice, group.id, "@Dana hello");
    assert.equal((await mentions(app, alice)).length, 0);
    assert.equal((await mentions(app, dana)).length, 0);
    assert.equal((await mentions(app, bob)).length, 0);
  });
});

test("mentions: a member who muted the chat gets no alert", async () => {
  await withApp(async (app) => {
    const { alice, bob, group } = await flat(app);
    await ok(app, "POST", `${chatPath(group.id)}/mute`, { token: bob.token, body: { muted: true } });
    await say(app, alice, group.id, "@Bob ping");
    assert.equal((await mentions(app, bob)).length, 0);
  });
});

test("mentions: a non-member who mentions someone is refused with 404 and nothing is recorded", async () => {
  await withApp(async (app) => {
    const { bob, group } = await flat(app);
    const mallory = await signUp(app, "Mallory");
    assert.equal((await say(app, mallory, group.id, "@Bob hi")).status, 404);
    assert.equal((await mentions(app, bob)).length, 0);
  });
});

test("mentions: the mentioned member gets the mention push and not the generic one, others still get it", async () => {
  await withApp(async (app) => {
    const { alice, bob, cara, group } = await flat(app);
    for (const who of [bob, cara]) {
      const endpoint = `https://push.example.test/${who.name.toLowerCase()}`;
      await ok(app, "POST", "/api/push/subscribe", { token: who.token, body: { endpoint, keys: { p256dh: "p", auth: "a" } } });
    }
    await say(app, alice, group.id, "@Bob private words");
    await app.chat.flush(true);
    const to = (name: string) => app.sent.filter((s) => s.endpoint.endsWith(`/${name}`));
    assert.equal(to("bob").length, 1);
    assert.match(to("bob")[0].payload.tag ?? "", /^chat-mention:/);
    assert.equal(to("bob")[0].payload.body, "Alice mentioned you");
    assert.equal(to("cara").length, 1);
    assert.equal(to("cara")[0].payload.body, "New message");
    assert.ok(!JSON.stringify(app.sent).includes("private words"));
  }, { env: VAPID });
});
