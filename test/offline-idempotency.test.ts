import assert from "node:assert/strict";
import test from "node:test";
import { DAY, api, makeGroup, makeItem, ok, signUp, withApp } from "./http.js";

const KEY = "key-aaaaaaaa-1";

async function setup(app: Parameters<Parameters<typeof withApp>[0]>[0]) {
  const alice = await signUp(app, "Alice");
  const group = await makeGroup(app, alice, "Flat");
  const box = (await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Tools" } })).box.id as string;
  const other = (await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Camp" } })).box.id as string;
  const item = await makeItem(app, alice, [group.id]);
  return { alice, box, other, item };
}

const boxOf = (app: { db: any }, id: string) => (app.db.prepare("SELECT box_id FROM items WHERE id = ?").get(id) as { box_id: string | null }).box_id;

test("idempotency: the same key twice runs the handler once and returns the same reply", async () => {
  await withApp(async (app) => {
    const { alice } = await setup(app);
    const send = () => api(app, "POST", "/api/shelves", { token: alice.token, body: { name: "Garage" }, headers: { "Idempotency-Key": KEY } });
    const first = await send();
    const second = await send();
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.deepEqual(second.json, first.json);
    const shelves = (await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves;
    assert.equal(shelves.filter((s: { name: string }) => s.name === "Garage").length, 1);
  });
});

test("idempotency: a stored 4xx is replayed too, and a key is per person", async () => {
  await withApp(async (app) => {
    const { alice, item } = await setup(app);
    const bob = await signUp(app, "Bob");
    const headers = { "Idempotency-Key": KEY };
    const bad = await api(app, "PUT", `/api/items/${item}/box`, { token: alice.token, body: { boxId: "nope" }, headers });
    assert.equal(bad.status, 404);
    const again = await api(app, "PUT", `/api/items/${item}/box`, { token: alice.token, body: { boxId: "nope" }, headers });
    assert.deepEqual([again.status, again.json], [404, bad.json]);
    const theirs = await api(app, "POST", "/api/shelves", { token: bob.token, body: { name: "Mine" }, headers });
    assert.equal(theirs.status, 201);
  });
});

test("idempotency: a key reused for another path is a 422, a bad key is a 400, no key just runs", async () => {
  await withApp(async (app) => {
    const { alice } = await setup(app);
    const headers = { "Idempotency-Key": KEY };
    await ok(app, "POST", "/api/shelves", { token: alice.token, status: 201, body: { name: "One" }, headers });
    const clash = await api(app, "POST", "/api/boxes", { token: alice.token, body: { name: "Two" }, headers });
    assert.equal(clash.status, 422);
    for (const bad of ["short", "has space!!!", "x".repeat(101)]) {
      const res = await api(app, "POST", "/api/shelves", { token: alice.token, body: { name: "Three" }, headers: { "Idempotency-Key": bad } });
      assert.equal(res.status, 400, bad);
    }
    await ok(app, "POST", "/api/shelves", { token: alice.token, status: 201, body: { name: "Four" } });
  });
});

test("idempotency: keys older than 7 days are pruned when a new one is stored", async () => {
  await withApp(async (app) => {
    const { alice } = await setup(app);
    await ok(app, "POST", "/api/shelves", { token: alice.token, status: 201, body: { name: "Old" }, headers: { "Idempotency-Key": KEY } });
    app.advance(8 * DAY);
    await ok(app, "POST", "/api/shelves", { token: alice.token, status: 201, body: { name: "New" }, headers: { "Idempotency-Key": "key-bbbbbbbb-2" } });
    const keys = app.db.prepare("SELECT key FROM idempotency_keys").all() as { key: string }[];
    assert.deepEqual(keys.map((k) => k.key), ["key-bbbbbbbb-2"]);
  });
});

test("expectBoxId: a move from where the phone thought it was works, a moved item is a 409, the same target is ok", async () => {
  await withApp(async (app) => {
    const { alice, box, other, item } = await setup(app);
    const put = (body: unknown) => api(app, "PUT", `/api/items/${item}/box`, { token: alice.token, body });
    assert.equal((await put({ boxId: box, expectBoxId: null })).status, 200);
    assert.equal(boxOf(app, item), box);
    await ok(app, "PUT", `/api/items/${item}/box`, { token: alice.token, body: { boxId: other } });
    const conflict = await put({ boxId: null, expectBoxId: box });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.error, "changed on another phone");
    assert.equal(boxOf(app, item), other);
    assert.equal((await put({ boxId: other, expectBoxId: box })).status, 200);
    assert.equal((await put({ boxId: null, expectBoxId: other })).status, 200);
    assert.equal(boxOf(app, item), null);
    assert.equal((await put({ boxId: null, expectBoxId: 5 })).status, 400);
  });
});

test("GET /api/offline/labels lists only my active labels and creates none", async () => {
  await withApp(async (app) => {
    const { alice, box, other } = await setup(app);
    const bob = await signUp(app, "Bob");
    const bobBox = (await ok(app, "POST", "/api/boxes", { token: bob.token, status: 201, body: { name: "Bob box" } })).box.id as string;
    const none = await ok(app, "GET", "/api/offline/labels", { token: alice.token });
    assert.deepEqual(none.labels, []);
    const label = (await ok(app, "GET", `/api/boxes/${box}/label`, { token: alice.token })).label;
    const old = (await ok(app, "GET", `/api/boxes/${other}/label`, { token: alice.token })).label;
    await ok(app, "POST", `/api/boxes/${other}/label/reprint`, { token: alice.token, status: 201 });
    await ok(app, "GET", `/api/boxes/${bobBox}/label`, { token: bob.token });
    const before = (app.db.prepare("SELECT COUNT(*) AS n FROM box_labels").get() as { n: number }).n;
    const list = (await ok(app, "GET", "/api/offline/labels", { token: alice.token })).labels as { token: string; code: string; boxId: string }[];
    assert.equal(list.length, 2);
    assert.deepEqual(list.find((l) => l.boxId === box), { token: label.token, code: label.code, boxId: box });
    assert.ok(!list.some((l) => l.token === old.token), "a revoked label is not listed");
    assert.ok(!list.some((l) => l.boxId === bobBox), "someone else's label is not listed");
    assert.equal((app.db.prepare("SELECT COUNT(*) AS n FROM box_labels").get() as { n: number }).n, before);
    assert.equal((await api(app, "GET", "/api/offline/labels")).status, 401);
  });
});
