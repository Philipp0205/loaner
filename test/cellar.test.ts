import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openDb } from "../src/db.js";
import { api, joinWith, makeGroup, makeItem, ok, signUp, withApp } from "./http.js";

const OLD_ITEMS = "CREATE TABLE items (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', available INTEGER NOT NULL DEFAULT 1, donation_cents INTEGER, photo BLOB, photo_type TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)";

const one = <T>(db: DatabaseSync, sql: string, ...args: (string | number)[]): T => db.prepare(sql).get(...args) as T;
const rows = <T>(db: DatabaseSync, sql: string): T[] => db.prepare(sql).all() as T[];

/** A database from before the Cellar: two owners with items, one with a request, and one user with no items. */
function seedOld(file: string): void {
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, recovery_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)");
  old.exec(OLD_ITEMS);
  old.exec("CREATE TABLE item_groups (item_id TEXT NOT NULL, group_id TEXT NOT NULL, PRIMARY KEY (item_id, group_id))");
  old.exec("CREATE TABLE requests (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, borrower_id TEXT NOT NULL, from_date TEXT NOT NULL, until_date TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', reply TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, auto_declined INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, decided_at INTEGER, handed_over_at INTEGER, returned_at INTEGER, reminded INTEGER NOT NULL DEFAULT 0, nudged_on TEXT)");
  for (const [id, name] of [["u1", "Olga"], ["u2", "Ben"], ["u3", "Cy"]]) old.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES (?, ?, ?, 1)").run(id, name, `h-${id}`);
  const item = old.prepare("INSERT INTO items (id, owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, 7)");
  item.run("i1", "u1", "Drill", 10);
  item.run("i2", "u1", "Tent", 20);
  item.run("i3", "u2", "Ladder", 30);
  old.prepare("INSERT INTO item_groups (item_id, group_id) VALUES ('i1', 'g1')").run();
  old.prepare("INSERT INTO requests (id, item_id, borrower_id, from_date, until_date, status, created_at) VALUES ('r1', 'i1', 'u3', '2026-06-01', '2026-06-02', 'pending', 5)").run();
  old.close();
}

function inTmp(fn: (file: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loaner-cellar-"));
  try {
    fn(path.join(dir, "loaner.db"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("cellar migration: old items become lendable inserts on My shelf, twice over, and nothing is lost", () => {
  inTmp((file) => {
    seedOld(file);
    for (let pass = 0; pass < 2; pass += 1) {
      const db = openDb(file);
      const items = rows<{ id: string; owner_id: string; lendable: number; shelf_id: string; announced_at: number; name: string }>(db, "SELECT * FROM items ORDER BY id");
      assert.deepEqual(items.map((i) => [i.id, i.name, i.lendable]), [["i1", "Drill", 1], ["i2", "Tent", 1], ["i3", "Ladder", 1]]);
      const shelves = rows<{ id: string; owner_id: string; name: string; position: number }>(db, "SELECT * FROM shelves ORDER BY owner_id");
      assert.deepEqual(shelves.map((s) => [s.owner_id, s.name, s.position]), [["u1", "My shelf", 0], ["u2", "My shelf", 0]], "one shelf per owner of items, none for u3");
      for (const item of items) assert.equal(item.shelf_id, shelves.find((s) => s.owner_id === item.owner_id)!.id);
      assert.deepEqual(items.map((i) => i.announced_at), [10, 20, 30], "existing items count as announced");
      assert.equal(one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM requests").n, 1);
      assert.equal(one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM item_groups").n, 1);
      const columns = rows<{ name: string }>(db, "PRAGMA table_info(items)").map((c) => c.name);
      for (const name of ["lendable", "shelf_id", "announced_at"]) assert.equal(columns.filter((c) => c === name).length, 1, name);
      db.close();
    }
  });
});

test("cellar migration: an item added after the migration stays private on a later start", () => {
  inTmp((file) => {
    seedOld(file);
    const first = openDb(file);
    const shelf = one<{ id: string }>(first, "SELECT id FROM shelves WHERE owner_id = 'u1'");
    first.prepare("INSERT INTO items (id, owner_id, name, shelf_id, created_at, updated_at) VALUES ('new', 'u1', 'Saw', ?, 99, 99)").run(shelf.id);
    first.close();
    const db = openDb(file);
    assert.equal(one<{ lendable: number }>(db, "SELECT lendable FROM items WHERE id = 'new'").lendable, 0);
    assert.equal(one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM shelves WHERE owner_id = 'u1'").n, 1);
    db.close();
  });
});

test("cellar: shelves are created lazily with My shelf and a fresh user has one", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    assert.equal((app.db.prepare("SELECT COUNT(*) AS n FROM shelves").get() as { n: number }).n, 0);
    const { shelves } = await ok(app, "GET", "/api/cellar", { token: alice.token });
    assert.deepEqual(shelves.map((s: any) => [s.name, s.position, s.inserts]), [["My shelf", 0, []]]);
    assert.equal((await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves.length, 1, "asking again adds nothing");
  });
});

test("cellar: create, rename and validate shelf names", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const made = await ok(app, "POST", "/api/shelves", { token: alice.token, status: 201, body: { name: "  Garage  " } });
    assert.equal(made.shelf.name, "Garage");
    assert.equal(made.shelf.position, 1);
    for (const name of ["", "   ", "x".repeat(41), 5, undefined]) {
      assert.equal((await api(app, "POST", "/api/shelves", { token: alice.token, body: { name } })).status, 400, JSON.stringify(name));
    }
    const renamed = await ok(app, "PATCH", `/api/shelves/${made.shelf.id}`, { token: alice.token, body: { name: "Shed" } });
    assert.equal(renamed.shelf.name, "Shed");
    assert.equal((await api(app, "PATCH", `/api/shelves/${made.shelf.id}`, { token: alice.token, body: { name: "" } })).status, 400);
    assert.equal((await api(app, "GET", "/api/cellar")).status, 401);
  });
});

test("cellar: reorder needs exactly my shelves and sets the order", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const a = (await ok(app, "POST", "/api/shelves", { token: alice.token, status: 201, body: { name: "A" } })).shelf.id;
    const b = (await ok(app, "POST", "/api/shelves", { token: alice.token, status: 201, body: { name: "B" } })).shelf.id;
    const first = (await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves[0].id;
    for (const ids of [[a, b], [a, b, first, first], [a, b, "nope"], [], "x"]) {
      assert.equal((await api(app, "PUT", "/api/shelves/order", { token: alice.token, body: { ids } })).status, 400, JSON.stringify(ids));
    }
    const done = await ok(app, "PUT", "/api/shelves/order", { token: alice.token, body: { ids: [b, first, a] } });
    assert.deepEqual(done.shelves.map((s: any) => s.id), [b, first, a]);
    assert.deepEqual((await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves.map((s: any) => s.position), [0, 1, 2]);
  });
});

test("cellar: delete only an empty shelf that is not the last one", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const only = (await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves[0].id;
    assert.equal((await api(app, "DELETE", `/api/shelves/${only}`, { token: alice.token })).status, 409, "the last shelf stays");
    const extra = (await ok(app, "POST", "/api/shelves", { token: alice.token, status: 201, body: { name: "Extra" } })).shelf.id;
    const item = await makeItem(app, alice, [], { lendable: false, shelfId: extra });
    assert.equal((await api(app, "DELETE", `/api/shelves/${extra}`, { token: alice.token })).status, 409, "a shelf with an insert stays");
    await ok(app, "PATCH", `/api/items/${item}`, { token: alice.token, body: { shelfId: only } });
    await ok(app, "DELETE", `/api/shelves/${extra}`, { token: alice.token });
    const cellar = (await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves;
    assert.equal(cellar.length, 1);
    assert.deepEqual(cellar[0].inserts.map((i: any) => i.id), [item]);
  });
});

test("cellar: other people's shelves are 404 and moving an insert there is refused", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const bob = await signUp(app, "Bob");
    const theirs = (await ok(app, "GET", "/api/cellar", { token: bob.token })).shelves[0].id;
    for (const [method, body] of [["PATCH", { name: "Mine now" }], ["DELETE", undefined]] as const) {
      assert.equal((await api(app, method, `/api/shelves/${theirs}`, { token: alice.token, body })).status, 404, method);
    }
    assert.equal((await api(app, "POST", "/api/items", { token: alice.token, body: { name: "Saw", shelfId: theirs } })).status, 404);
    const item = await makeItem(app, alice, [], { lendable: false });
    assert.equal((await api(app, "PATCH", `/api/items/${item}`, { token: alice.token, body: { shelfId: theirs } })).status, 404);
    assert.equal((await ok(app, "GET", "/api/cellar", { token: bob.token })).shelves[0].inserts.length, 0);
  });
});

test("cellar: new items are private on the first shelf, newest first, with lendable and shelfId in the view", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const created = await ok(app, "POST", "/api/items", { token: alice.token, status: 201, body: { name: "Saw" } });
    assert.equal(created.item.lendable, false);
    const first = (await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves[0];
    assert.equal(created.item.shelfId, first.id);
    app.advance(1000);
    const flat = await makeGroup(app, alice, "Flat");
    const second = await makeItem(app, alice, [flat.id], { name: "Drill" });
    const view = (await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves[0];
    assert.deepEqual(view.inserts.map((i: any) => [i.id, i.lendable]), [[second, true], [created.item.id, false]]);
    assert.equal((await api(app, "POST", "/api/items", { token: alice.token, body: { name: "X", lendable: "yes" } })).status, 400);
    await joinWith(app, await signUp(app, "Bob"), flat.inviteCode);
  });
});
