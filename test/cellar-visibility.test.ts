import assert from "node:assert/strict";
import test from "node:test";
import { api, joinWith, makeBareGroup, makeGroup, makeItem, ok, signUp, withApp, type AppCtx, type Person } from "./http.js";

type Note = { type: string; title: string; itemId: string | null };
const notes = async (app: AppCtx, who: Person) => (await ok(app, "GET", "/api/notifications", { token: who.token })).notifications as Note[];
const ask = (app: AppCtx, who: Person, item: string) =>
  api(app, "POST", `/api/items/${item}/requests`, { token: who.token, body: { from: "2026-06-02", until: "2026-06-03", message: "Please?" } });

/** Alice and Bob share Flat. Alice owns a private item and a lendable one, both put in Flat. */
async function world(app: AppCtx) {
  const alice = await signUp(app, "Alice");
  const bob = await signUp(app, "Bob");
  const flat = await makeBareGroup(app, alice, "Flat");
  await joinWith(app, bob, flat.inviteCode);
  const secret = await makeItem(app, alice, [flat.id], { name: "Secret", lendable: false });
  const open = await makeItem(app, alice, [flat.id], { name: "Open" });
  return { alice, bob, flat, secret, open };
}

test("visibility: a private item is hidden from a group member in the group list, detail, requests, comments and messages", async () => {
  await withApp(async (app) => {
    const { alice, bob, flat, secret, open } = await world(app);
    const listed = (await ok(app, "GET", `/api/groups/${flat.id}/items`, { token: bob.token })).items.map((i: any) => i.id);
    assert.deepEqual(listed, [open]);
    assert.equal((await api(app, "GET", `/api/items/${secret}`, { token: bob.token })).status, 404);
    assert.equal((await ask(app, bob, secret)).status, 404);
    assert.equal((await api(app, "GET", `/api/items/${secret}/comments`, { token: bob.token })).status, 404);
    assert.equal((await api(app, "POST", `/api/items/${secret}/comments`, { token: bob.token, body: { text: "hi" } })).status, 404);
    assert.equal((await api(app, "GET", `/api/items/${secret}/messages`, { token: bob.token })).status, 404);
    assert.equal((await api(app, "GET", `/api/items/${secret}/photos/1`, { token: bob.token })).status, 404);
    const mine = (await ok(app, "GET", "/api/items/mine", { token: alice.token })).items.map((i: any) => i.id).sort();
    assert.deepEqual(mine, [secret, open].sort(), "the owner sees both");
    assert.equal((await api(app, "GET", `/api/items/${secret}`, { token: alice.token })).status, 200);
    assert.equal((await ok(app, "GET", `/api/items/${secret}/comments`, { token: alice.token })).comments.length, 0);
  });
});

test("visibility: switching a private item on makes it visible, and off hides it again", async () => {
  await withApp(async (app) => {
    const { alice, bob, flat, secret } = await world(app);
    await ok(app, "PATCH", `/api/items/${secret}`, { token: alice.token, body: { lendable: true } });
    assert.equal((await api(app, "GET", `/api/items/${secret}`, { token: bob.token })).status, 200);
    assert.ok((await ok(app, "GET", `/api/groups/${flat.id}/items`, { token: bob.token })).items.some((i: any) => i.id === secret));
    assert.equal((await ask(app, bob, secret)).status, 201);
    assert.equal((await api(app, "POST", `/api/items/${secret}/comments`, { token: bob.token, body: { text: "hi" } })).status, 201);
  });
});

test("visibility: lendable without a group is 400, and a lendable item in no group is hidden from others", async () => {
  await withApp(async (app) => {
    const { alice, bob } = await world(app);
    const loose = await makeItem(app, alice, [], { name: "Loose", lendable: false });
    const res = await api(app, "PATCH", `/api/items/${loose}`, { token: alice.token, body: { lendable: true } });
    assert.equal(res.status, 400);
    assert.equal(res.json.error, "choose at least one group");
    assert.equal((await api(app, "GET", `/api/items/${loose}`, { token: alice.token })).json.item.lendable, false);
    assert.equal((await api(app, "GET", `/api/items/${loose}`, { token: bob.token })).status, 404);
  });
});

test("visibility: turning an item private is 409 while a request is pending, approved or lent, and fine once closed", async () => {
  await withApp(async (app) => {
    const { alice, bob, open } = await world(app);
    const made = await ask(app, bob, open);
    const id = made.json.request.id;
    const off = () => api(app, "PATCH", `/api/items/${open}`, { token: alice.token, body: { lendable: false } });
    for (const step of [null, "approve", "handover"]) {
      if (step) await ok(app, "POST", `/api/requests/${id}/${step}`, { token: alice.token, body: {} });
      const res = await off();
      assert.equal(res.status, 409, String(step));
      assert.equal(res.json.error, "close the open requests first");
    }
    await ok(app, "POST", `/api/requests/${id}/return`, { token: alice.token, body: {} });
    assert.equal((await off()).status, 200);
    assert.equal((await api(app, "GET", `/api/items/${open}`, { token: bob.token })).status, 404);
  });
});

test("visibility: a private item is not in the group list when the owner has several groups", async () => {
  await withApp(async (app) => {
    const { alice, bob, secret } = await world(app);
    const club = await makeBareGroup(app, alice, "Club");
    await joinWith(app, bob, club.inviteCode);
    await ok(app, "PATCH", `/api/items/${secret}`, { token: alice.token, body: { groupIds: [club.id] } });
    assert.equal((await ok(app, "GET", `/api/groups/${club.id}/items`, { token: bob.token })).items.length, 0);
  });
});

test("notifications: only a lendable create, and the first switch to lendable, tell the group", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const bob = await signUp(app, "Bob");
    const flat = await makeGroup(app, alice, "Flat");
    await joinWith(app, bob, flat.inviteCode);
    const quiet = await makeItem(app, alice, [flat.id], { name: "Quiet", lendable: false });
    assert.deepEqual(await notes(app, bob), [], "a private item says nothing");
    await ok(app, "PATCH", `/api/items/${quiet}`, { token: alice.token, body: { name: "Quiet one" } });
    assert.deepEqual(await notes(app, bob), [], "editing a private item says nothing");
    await ok(app, "PATCH", `/api/items/${quiet}`, { token: alice.token, body: { lendable: true } });
    const first = await notes(app, bob);
    assert.deepEqual(first.map((n) => [n.type, n.title, n.itemId]), [["item_new", "Alice added Quiet one", quiet]]);
    await ok(app, "PATCH", `/api/items/${quiet}`, { token: alice.token, body: { lendable: false } });
    await ok(app, "PATCH", `/api/items/${quiet}`, { token: alice.token, body: { lendable: true } });
    assert.equal((await notes(app, bob)).length, 1, "switching on again does not repeat it");
    await makeItem(app, alice, [flat.id], { name: "Loud" });
    assert.equal((await notes(app, bob)).length, 2, "a lendable create tells the group once");
  });
});
