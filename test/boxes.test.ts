import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openDb } from "../src/db.js";
import { api, joinWith, makeBareGroup, makeGroup, makeItem, ok, signUp, withApp, type AppCtx, type Person } from "./http.js";

const one = <T>(db: DatabaseSync, sql: string, ...args: (string | number)[]): T => db.prepare(sql).get(...args) as T;
const rows = <T>(db: DatabaseSync, sql: string): T[] => db.prepare(sql).all() as T[];

/** A database as PR 3 left it: users, a shelf and items with shelf_id and lendable, but no boxes. */
function seedOld(file: string): void {
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, recovery_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)");
  old.exec("CREATE TABLE shelves (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, position INTEGER NOT NULL, created_at INTEGER NOT NULL)");
  old.exec("CREATE TABLE items (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', available INTEGER NOT NULL DEFAULT 1, donation_cents INTEGER, photo BLOB, photo_type TEXT, lendable INTEGER NOT NULL DEFAULT 0, announced_at INTEGER, shelf_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
  old.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Olga', 'h1', 1)").run();
  old.prepare("INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES ('s1', 'u1', 'My shelf', 0, 1)").run();
  const item = old.prepare("INSERT INTO items (id, owner_id, name, lendable, announced_at, shelf_id, created_at, updated_at) VALUES (?, 'u1', ?, ?, 1, 's1', 10, 7)");
  item.run("i1", "Drill", 1);
  item.run("i2", "Tent", 0);
  old.close();
}

test("boxes migration: adds the tables and items.box_id twice, items stay loose and untouched", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loaner-boxes-"));
  try {
    const file = path.join(dir, "loaner.db");
    seedOld(file);
    for (let pass = 0; pass < 2; pass += 1) {
      const db = openDb(file);
      const items = rows<{ id: string; lendable: number; shelf_id: string; box_id: string | null }>(db, "SELECT * FROM items ORDER BY id");
      assert.deepEqual(items.map((i) => [i.id, i.lendable, i.shelf_id, i.box_id]), [["i1", 1, "s1", null], ["i2", 0, "s1", null]]);
      const columns = rows<{ name: string }>(db, "PRAGMA table_info(items)").map((c) => c.name);
      assert.equal(columns.filter((c) => c === "box_id").length, 1);
      assert.equal(one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM boxes").n, 0);
      assert.equal(one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM box_groups").n, 0);
      assert.equal(one<{ color: string }>(db, "SELECT dflt_value AS color FROM pragma_table_info('boxes') WHERE name = 'color'").color, "'gray'");
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const shelfOf = (app: AppCtx, itemId: string) => ({ ...(app.db.prepare("SELECT shelf_id, box_id FROM items WHERE id = ?").get(itemId) as { shelf_id: string; box_id: string | null }) });

async function twoShelves(app: AppCtx, who: Person) {
  const first = (await ok(app, "GET", "/api/cellar", { token: who.token })).shelves[0].id as string;
  const second = (await ok(app, "POST", "/api/shelves", { token: who.token, status: 201, body: { name: "Garage" } })).shelf.id as string;
  return { first, second };
}

test("boxes store: create with defaults, validate name and color, lendable needs a group", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const flat = await makeGroup(app, alice, "Flat");
    const { first } = await twoShelves(app, alice);
    const made = await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Camping" } });
    assert.deepEqual([made.box.name, made.box.color, made.box.lendable, made.box.shelfId, made.box.count], ["Camping", "gray", false, first, 0]);
    for (const color of ["blue", "red", "green", "yellow", "black", "natural"]) {
      assert.equal((await api(app, "POST", "/api/boxes", { token: alice.token, body: { name: color, color } })).status, 201, color);
    }
    for (const color of ["pink", "", 3, null]) assert.equal((await api(app, "POST", "/api/boxes", { token: alice.token, body: { name: "X", color } })).status, 400, String(color));
    for (const name of ["", "  ", "x".repeat(41), 4]) assert.equal((await api(app, "POST", "/api/boxes", { token: alice.token, body: { name } })).status, 400);
    const bad = await api(app, "POST", "/api/boxes", { token: alice.token, body: { name: "Open", lendable: true } });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, "choose at least one group");
    const shared = await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Open", lendable: true, groupIds: [flat.id] } });
    assert.deepEqual(shared.box.groupIds, [flat.id]);
    assert.equal((await api(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { color: "pink" } })).status, 400);
    assert.equal((await api(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { lendable: true } })).status, 400);
    const patched = await ok(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { name: "Tent box", note: "poles inside", color: "green", lendable: true, groupIds: [flat.id] } });
    assert.deepEqual([patched.box.name, patched.box.note, patched.box.color, patched.box.lendable], ["Tent box", "poles inside", "green", true]);
  });
});

test("boxes store: put in and take out keeps shelf_id in sync, moving a box moves its inserts, delete makes them loose", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const { first, second } = await twoShelves(app, alice);
    const box = (await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Camping", shelfId: second } })).box.id as string;
    const drill = await makeItem(app, alice, [], { lendable: false, shelfId: first });
    assert.deepEqual(shelfOf(app, drill), { shelf_id: first, box_id: null });

    await ok(app, "PUT", `/api/items/${drill}/box`, { token: alice.token, body: { boxId: box } });
    assert.deepEqual(shelfOf(app, drill), { shelf_id: second, box_id: box }, "it takes the box's shelf");
    assert.equal((await api(app, "PATCH", `/api/items/${drill}`, { token: alice.token, body: { shelfId: first } })).status, 409, "an insert in a box cannot be moved alone");

    await ok(app, "PUT", `/api/items/${drill}/box`, { token: alice.token, body: { boxId: null } });
    assert.deepEqual(shelfOf(app, drill), { shelf_id: second, box_id: null }, "taken out, loose on the same shelf");

    await ok(app, "PUT", `/api/items/${drill}/box`, { token: alice.token, body: { boxId: box } });
    await ok(app, "PATCH", `/api/boxes/${box}`, { token: alice.token, body: { shelfId: first } });
    assert.deepEqual(shelfOf(app, drill), { shelf_id: first, box_id: box }, "the box took its insert along");

    const cellar = (await ok(app, "GET", "/api/cellar", { token: alice.token })).shelves;
    assert.deepEqual(cellar[0].boxes.map((b: any) => [b.id, b.count, b.inserts.map((i: any) => i.id)]), [[box, 1, [drill]]]);
    assert.deepEqual(cellar[0].inserts, [], "an insert in a box is not loose");
    assert.equal(cellar[1].boxes.length, 0);

    assert.equal((await api(app, "DELETE", `/api/shelves/${first}`, { token: alice.token })).status, 409, "a shelf with a box stays");
    await ok(app, "DELETE", `/api/boxes/${box}`, { token: alice.token });
    assert.deepEqual(shelfOf(app, drill), { shelf_id: first, box_id: null }, "loose on the box's shelf");
    assert.equal((await ok(app, "GET", `/api/items/${drill}`, { token: alice.token })).item.id, drill, "the insert is not deleted");
    assert.equal((await api(app, "GET", `/api/boxes/${box}`, { token: alice.token })).status, 404);
    assert.equal((await api(app, "PUT", `/api/items/${drill}/box`, { token: alice.token, body: { boxId: 5 } })).status, 400);
  });
});

/** Alice owns a lendable box (with a lendable and a private insert), a private box (with a lendable insert) and a lendable box shared with nobody. */
async function shelfWorld(app: AppCtx) {
  const alice = await signUp(app, "Alice");
  const bob = await signUp(app, "Bob");
  const flat = await makeBareGroup(app, alice, "Flat");
  const club = await makeBareGroup(app, alice, "Club");
  await joinWith(app, bob, flat.inviteCode);
  const box = async (name: string, body: Record<string, unknown>) => (await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name, ...body } })).box.id as string;
  const open = await box("Open box", { lendable: true, groupIds: [flat.id] });
  const hidden = await box("Hidden box", {});
  const clubOnly = await box("Club box", { lendable: true, groupIds: [club.id] });
  const put = async (item: string, boxId: string) => ok(app, "PUT", `/api/items/${item}/box`, { token: alice.token, body: { boxId } });
  const lendIn = await makeItem(app, alice, [flat.id], { name: "Lendable in open" });
  const privateIn = await makeItem(app, alice, [flat.id], { name: "Private in open", lendable: false });
  const lendHidden = await makeItem(app, alice, [flat.id], { name: "Lendable in hidden" });
  const lendClub = await makeItem(app, alice, [flat.id], { name: "Lendable in club box" });
  const loose = await makeItem(app, alice, [flat.id], { name: "Loose one" });
  await put(lendIn, open);
  await put(privateIn, open);
  await put(lendHidden, hidden);
  await put(lendClub, clubOnly);
  return { alice, bob, flat, open, hidden, clubOnly, lendIn, privateIn, lendHidden, lendClub, loose };
}

test("boxes visibility: a lendable box shows with only its lendable inserts, the rest show loose without the hidden box", async () => {
  await withApp(async (app) => {
    const w = await shelfWorld(app);
    const shelf = await ok(app, "GET", `/api/groups/${w.flat.id}/shelf`, { token: w.bob.token });
    assert.deepEqual(shelf.boxes.map((b: any) => [b.id, b.name, b.count, b.inserts.map((i: any) => i.id)]), [[w.open, "Open box", 1, [w.lendIn]]], "case 1 and 4: only the shared lendable box, with its lendable insert");
    assert.deepEqual(shelf.loose.map((i: any) => i.id).sort(), [w.lendHidden, w.lendClub, w.loose].sort(), "case 2 and 3: others show on their own");
    const text = JSON.stringify(shelf);
    assert.ok(!text.includes("Hidden box") && !text.includes("Club box"), "hidden boxes are never named");
    for (const insert of shelf.loose.filter((i: any) => i.id !== w.loose)) assert.equal(insert.boxId, null, "no hidden box id on the insert");
    assert.ok(!text.includes(w.hidden) && !text.includes(w.clubOnly));
    assert.equal((await ok(app, "GET", `/api/items/${w.lendHidden}`, { token: w.bob.token })).item.boxId, null);
    assert.equal((await ok(app, "GET", `/api/items/${w.lendIn}`, { token: w.bob.token })).item.boxId, w.open);
    assert.equal((await ok(app, "GET", `/api/items/${w.lendHidden}`, { token: w.alice.token })).item.boxId, w.hidden, "the owner sees it");
    const all = await ok(app, "GET", `/api/groups/${w.flat.id}/items`, { token: w.bob.token });
    assert.equal(all.items.length, 4, "the old list still has every lendable insert");
  });
});

test("boxes visibility: GET /api/boxes/:id is the owner's, or a shared lendable box with only visible inserts", async () => {
  await withApp(async (app) => {
    const w = await shelfWorld(app);
    const seen = (await ok(app, "GET", `/api/boxes/${w.open}`, { token: w.bob.token })).box;
    assert.deepEqual(seen.inserts.map((i: any) => i.id), [w.lendIn]);
    assert.equal(seen.shelfId, null);
    const mine = (await ok(app, "GET", `/api/boxes/${w.open}`, { token: w.alice.token })).box;
    assert.deepEqual(mine.inserts.map((i: any) => i.id).sort(), [w.lendIn, w.privateIn].sort());
    for (const id of [w.hidden, w.clubOnly, "nope"]) assert.equal((await api(app, "GET", `/api/boxes/${id}`, { token: w.bob.token })).status, 404, id);
    assert.equal((await api(app, "GET", `/api/groups/${w.flat.id}/shelf`)).status, 401);
    const outsider = await signUp(app, "Eve");
    assert.equal((await api(app, "GET", `/api/groups/${w.flat.id}/shelf`, { token: outsider.token })).status, 404);
    assert.equal((await api(app, "GET", `/api/boxes/${w.open}`, { token: outsider.token })).status, 404);
  });
});

test("boxes: other people's boxes and inserts are 404 for every change", async () => {
  await withApp(async (app) => {
    const w = await shelfWorld(app);
    const bobBox = (await ok(app, "POST", "/api/boxes", { token: w.bob.token, status: 201, body: { name: "Bob's" } })).box.id as string;
    const bobItem = await makeItem(app, w.bob, [w.flat.id], { name: "Bob's saw" });
    const aliceShelf = (await ok(app, "GET", "/api/cellar", { token: w.alice.token })).shelves[0].id as string;
    assert.equal((await api(app, "PATCH", `/api/boxes/${w.open}`, { token: w.bob.token, body: { name: "Mine" } })).status, 404);
    assert.equal((await api(app, "DELETE", `/api/boxes/${w.open}`, { token: w.bob.token })).status, 404);
    assert.equal((await api(app, "PUT", `/api/items/${w.lendIn}/box`, { token: w.bob.token, body: { boxId: bobBox } })).status, 404, "not his insert");
    assert.equal((await api(app, "PUT", `/api/items/${bobItem}/box`, { token: w.bob.token, body: { boxId: w.open } })).status, 404, "not his box");
    assert.equal((await api(app, "PUT", `/api/items/${bobItem}/box`, { token: w.alice.token, body: { boxId: w.open } })).status, 404, "an item of Bob's is not Alice's to move");
    assert.equal((await api(app, "POST", "/api/boxes", { token: w.bob.token, body: { name: "X", shelfId: aliceShelf } })).status, 404, "not his shelf");
    assert.equal((await api(app, "PATCH", `/api/boxes/${bobBox}`, { token: w.bob.token, body: { shelfId: aliceShelf } })).status, 404);
    assert.equal((await api(app, "POST", "/api/boxes", { token: w.bob.token, body: { name: "X", lendable: true, groupIds: [(await makeGroup(app, w.alice, "Secret")).id] } })).status, 400, "only groups he is in");
    assert.equal(shelfOf(app, w.lendIn).box_id, w.open);
  });
});
