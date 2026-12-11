import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDb } from "../src/db.js";
import { migrateExample } from "../src/example/schema.js";
import { api, joinWith, makeGroup, ok, signUp, withApp } from "./http.js";

const NAMES = ["Camping stove", "Dishes", "Lamp", "Sleeping bag", "Sleeping mats", "Tent"];

test("example: a new group gets the Camping box with 6 inserts, owned by the creator, visible to a member", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const bob = await signUp(app, "Bob");
    const flat = await makeGroup(app, alice, "Flat");
    await joinWith(app, bob, flat.inviteCode);
    const shelf = await ok(app, "GET", `/api/groups/${flat.id}/shelf`, { token: bob.token });
    assert.equal(shelf.boxes.length, 1);
    const box = shelf.boxes[0];
    assert.equal(box.name, "Camping box");
    assert.equal(box.color, "gray");
    assert.equal(box.example, true);
    assert.equal(box.owner.id, alice.id);
    assert.equal(box.count, 6);
    assert.deepEqual(box.inserts.map((i: any) => i.name).sort(), NAMES);
    assert.equal(box.inserts.find((i: any) => i.name === "Sleeping mats").note, "2 pcs");
    assert.ok(box.inserts.every((i: any) => i.category === "Camping" && i.photoIds.length === 0));
    assert.deepEqual(shelf.loose, []);
    const page = (await ok(app, "GET", `/api/boxes/${box.id}`, { token: alice.token })).box;
    assert.equal(page.example, true);
    assert.deepEqual(page.history, []);
    const cellar = await ok(app, "GET", "/api/cellar", { token: alice.token });
    assert.equal(cellar.shelves[0].boxes[0].example, true);
  });
});

test("example: no notifications or pushes for the seeded inserts, and no loans or comments", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    await makeGroup(app, alice, "Flat");
    const notes = app.db.prepare("SELECT COUNT(*) AS n FROM notifications").get() as { n: number };
    assert.equal(notes.n, 0);
    assert.equal(app.sent.length, 0);
    const requests = app.db.prepare("SELECT COUNT(*) AS n FROM requests").get() as { n: number };
    assert.equal(requests.n, 0);
  });
});

test("example: a normal box is not an example and keeps its inserts when deleted", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    await makeGroup(app, alice, "Flat");
    const box = (await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Mine" } })).box;
    assert.equal(box.example, false);
    const item = (await ok(app, "POST", "/api/items", { token: alice.token, status: 201, body: { name: "Saw" } })).item.id;
    await ok(app, "PUT", `/api/items/${item}/box`, { token: alice.token, body: { boxId: box.id } });
    await ok(app, "DELETE", `/api/boxes/${box.id}`, { token: alice.token });
    const mine = (await ok(app, "GET", "/api/items/mine", { token: alice.token })).items.map((i: any) => i.name);
    assert.ok(mine.includes("Saw"));
  });
});

test("example: deleting it removes its inserts but keeps an insert that was taken out", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const flat = await makeGroup(app, alice, "Flat");
    const box = (await ok(app, "GET", `/api/groups/${flat.id}/shelf`, { token: alice.token })).boxes[0];
    const tent = box.inserts.find((i: any) => i.name === "Tent").id;
    await ok(app, "PUT", `/api/items/${tent}/box`, { token: alice.token, body: { boxId: null } });
    await ok(app, "DELETE", `/api/boxes/${box.id}`, { token: alice.token });
    const mine = (await ok(app, "GET", "/api/items/mine", { token: alice.token })).items.map((i: any) => i.name);
    assert.deepEqual(mine, ["Tent"]);
  });
});

test("example: deleting is refused while a request is open, and nothing changes", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const bob = await signUp(app, "Bob");
    const flat = await makeGroup(app, alice, "Flat");
    await joinWith(app, bob, flat.inviteCode);
    const box = (await ok(app, "GET", `/api/groups/${flat.id}/shelf`, { token: bob.token })).boxes[0];
    const tent = box.inserts.find((i: any) => i.name === "Tent").id;
    await ok(app, "POST", `/api/items/${tent}/requests`, { token: bob.token, status: 201, body: { from: "2026-06-02", until: "2026-06-04" } });
    assert.equal((await api(app, "DELETE", `/api/boxes/${box.id}`, { token: alice.token })).status, 409);
    const after = (await ok(app, "GET", `/api/boxes/${box.id}`, { token: alice.token })).box;
    assert.equal(after.count, 6);
  });
});

/** A file database with an old-style group (no example yet) made by dropping the marker. */
function legacyDb(file: string) {
  const db = openDb(file);
  db.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Una', 'h1', 1), ('u2', 'Uli', 'h2', 2), ('u3', 'Ute', 'h3', 3)").run();
  const group = db.prepare("INSERT INTO groups (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, 10)");
  group.run("g1", "Has creator", "AAAAAA", "u1");
  group.run("g2", "Creator left", "BBBBBB", "u1");
  group.run("g3", "Empty", "CCCCCC", "u1");
  const member = db.prepare("INSERT INTO memberships (group_id, user_id, joined_at) VALUES (?, ?, ?)");
  member.run("g1", "u1", 1);
  member.run("g2", "u3", 5);
  member.run("g2", "u2", 3);
  return db;
}

const count = (db: ReturnType<typeof openDb>, sql: string): number => (db.prepare(sql).get() as { n: number }).n;

test("example backfill: adds the box to existing groups once, to the right owner, and marks all groups", () => {
  const db = legacyDb(":memory:");
  migrateExample(db);
  const owners = db.prepare("SELECT b.owner_id, bg.group_id FROM boxes b JOIN box_groups bg ON bg.box_id = b.id ORDER BY bg.group_id").all() as any[];
  assert.deepEqual(owners.map((r) => [r.group_id, r.owner_id]), [["g1", "u1"], ["g2", "u2"]], "creator, else earliest member, none for the empty group");
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM items WHERE is_example = 1"), 12);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM groups WHERE example_seeded_at IS NULL"), 0, "skipped groups are marked too");
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM notifications"), 0);
  const shelf = db.prepare("SELECT name FROM shelves WHERE owner_id = 'u1'").all() as any[];
  assert.deepEqual(shelf.map((r) => r.name), ["My shelf"]);
  migrateExample(db);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM boxes"), 2, "second run adds nothing");
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM items"), 12);
});

test("example backfill: a deleted example does not come back after a restart", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "example-box-"));
  const file = path.join(dir, "app.db");
  try {
    const first = legacyDb(file);
    migrateExample(first);
    first.exec("DELETE FROM items WHERE is_example = 1; DELETE FROM boxes WHERE is_example = 1");
    first.close();
    const second = openDb(file);
    assert.equal(count(second, "SELECT COUNT(*) AS n FROM boxes"), 0);
    assert.equal(count(second, "SELECT COUNT(*) AS n FROM items"), 0);
    second.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("example backfill: opening an already migrated file twice keeps the counts", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "example-box-"));
  const file = path.join(dir, "app.db");
  try {
    const first = openDb(file);
    first.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Una', 'h1', 1)").run();
    first.prepare("INSERT INTO groups (id, name, invite_code, created_by, created_at) VALUES ('g1', 'G', 'AAAAAA', 'u1', 1)").run();
    first.prepare("INSERT INTO memberships (group_id, user_id, joined_at) VALUES ('g1', 'u1', 1)").run();
    first.close();
    for (let run = 0; run < 2; run++) {
      const db = openDb(file);
      assert.equal(count(db, "SELECT COUNT(*) AS n FROM boxes"), 1);
      assert.equal(count(db, "SELECT COUNT(*) AS n FROM items"), 6);
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
