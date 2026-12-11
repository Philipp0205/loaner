import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openDb } from "../src/db.js";
import { api, joinWith, makeGroup, ok, signUp, withApp, type AppCtx, type Person } from "./http.js";

const rows = <T>(db: DatabaseSync, sql: string, ...args: (string | number)[]): T[] => db.prepare(sql).all(...args) as T[];

test("labels migration: adds box_labels twice and keeps boxes and items untouched", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loaner-labels-"));
  try {
    const file = path.join(dir, "loaner.db");
    // A database as PR 5 left it: a box and an insert, no box_labels table.
    const old = openDb(file);
    old.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Olga', 'h1', 1)").run();
    old.prepare("INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES ('s1', 'u1', 'My shelf', 0, 1)").run();
    old.prepare("INSERT INTO boxes (id, owner_id, shelf_id, name, position, created_at, updated_at) VALUES ('b1', 'u1', 's1', 'Camping', 0, 1, 1)").run();
    old.prepare("INSERT INTO items (id, owner_id, name, box_id, shelf_id, lendable, created_at, updated_at) VALUES ('i1', 'u1', 'Tent', 'b1', 's1', 1, 1, 1)").run();
    old.exec("DROP TABLE box_labels");
    old.close();
    for (let pass = 0; pass < 2; pass += 1) {
      const db = openDb(file);
      assert.deepEqual(rows<{ id: string }>(db, "SELECT id FROM boxes").map((r) => r.id), ["b1"]);
      assert.deepEqual(rows<{ id: string; box_id: string }>(db, "SELECT id, box_id FROM items").map((r) => [r.id, r.box_id]), [["i1", "b1"]]);
      assert.deepEqual(rows<{ name: string }>(db, "PRAGMA table_info(box_labels)").map((c) => c.name), ["token", "code", "box_id", "created_at", "revoked_at"]);
      const indexes = rows<{ name: string }>(db, "SELECT name FROM pragma_index_list('box_labels')").map((r) => r.name);
      assert.ok(indexes.includes("box_labels_code_active") && indexes.includes("box_labels_box"), indexes.join());
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("labels table: the code is unique only among active labels, and deleting a box deletes its labels", () => {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Olga', 'h1', 1)").run();
  db.prepare("INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES ('s1', 'u1', 'My shelf', 0, 1)").run();
  db.prepare("INSERT INTO boxes (id, owner_id, shelf_id, name, position, created_at, updated_at) VALUES ('b1', 'u1', 's1', 'A', 0, 1, 1)").run();
  db.prepare("INSERT INTO boxes (id, owner_id, shelf_id, name, position, created_at, updated_at) VALUES ('b2', 'u1', 's1', 'B', 1, 1, 1)").run();
  const add = db.prepare("INSERT INTO box_labels (token, code, box_id, created_at, revoked_at) VALUES (?, ?, ?, 1, ?)");
  add.run("t1", "AAAAAA", "b1", 5);
  add.run("t2", "AAAAAA", "b1", null);
  assert.throws(() => add.run("t3", "AAAAAA", "b2", null), /UNIQUE/);
  db.prepare("DELETE FROM boxes WHERE id = 'b1'").run();
  assert.equal(rows(db, "SELECT * FROM box_labels").length, 0);
  db.close();
});

type World = { owner: Person; friend: Person; stranger: Person; groupId: string; shared: string; hidden: string; unshared: string };

/** Ana owns a lendable box shared with Flat, a private box, and a lendable box with no group. Ben is in Flat, Cleo is not. */
async function world(app: AppCtx): Promise<World> {
  const owner = await signUp(app, "Ana");
  const friend = await signUp(app, "Ben");
  const stranger = await signUp(app, "Cleo");
  const flat = await makeGroup(app, owner, "Flat");
  await joinWith(app, friend, flat.inviteCode);
  const box = async (name: string, body: Record<string, unknown>) => (await ok(app, "POST", "/api/boxes", { token: owner.token, status: 201, body: { name, ...body } })).box.id as string;
  const shared = await box("Camping", { lendable: true, groupIds: [flat.id] });
  const hidden = await box("Secret", {});
  const other = await makeGroup(app, owner, "Club");
  const unshared = await box("Club box", { lendable: true, groupIds: [other.id] });
  return { owner, friend, stranger, groupId: flat.id, shared, hidden, unshared };
}

const labelOf = async (app: AppCtx, who: Person, boxId: string) => (await ok(app, "GET", `/api/boxes/${boxId}/label`, { token: who.token })).label as { token: string; code: string; url: string };

test("label: made on first use, the same one after, with a long URL safe token and a 6 character code", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const first = await labelOf(app, w.owner, w.shared);
    const again = await labelOf(app, w.owner, w.shared);
    assert.deepEqual(again, first);
    assert.match(first.token, /^[A-Za-z0-9_-]{32,}$/, "at least 192 bits of URL safe token");
    assert.match(first.code, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    assert.equal(first.url, `${app.ctx.config.appOrigin}/app#/b/${first.token}`);
    const other = await labelOf(app, w.owner, w.hidden);
    assert.notEqual(other.token, first.token);
    assert.notEqual(other.code, first.code);
    assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM box_labels WHERE box_id = ? AND revoked_at IS NULL").get(w.shared)?.n, 1);
  });
});

test("label: owner only, others get 404 whether the box is shared or not", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    for (const who of [w.friend, w.stranger]) {
      assert.equal((await api(app, "GET", `/api/boxes/${w.shared}/label`, { token: who.token })).status, 404);
      assert.equal((await api(app, "POST", `/api/boxes/${w.shared}/label/reprint`, { token: who.token })).status, 404);
    }
    assert.equal((await api(app, "GET", `/api/boxes/nope/label`, { token: w.owner.token })).status, 404);
    assert.equal((await api(app, "GET", `/api/boxes/${w.shared}/label`)).status, 401);
    assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM box_labels").get()?.n, 0, "a refused call makes no label");
  });
});

test("reprint: revokes the old token and code and makes a new active one", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const old = await labelOf(app, w.owner, w.shared);
    const res = await api(app, "POST", `/api/boxes/${w.shared}/label/reprint`, { token: w.owner.token });
    assert.equal(res.status, 201);
    const fresh = res.json.label as { token: string; code: string };
    assert.notEqual(fresh.token, old.token);
    const current = await labelOf(app, w.owner, w.shared);
    assert.equal(current.token, fresh.token);
    assert.equal(current.code, fresh.code);
    const states = rows<{ token: string; revoked: number }>(app.db, "SELECT token, revoked_at IS NOT NULL AS revoked FROM box_labels WHERE box_id = ? ORDER BY revoked DESC", w.shared);
    assert.deepEqual(states.map((s) => [s.token === old.token, s.revoked]), [[true, 1], [false, 0]], "one revoked, one active");
    assert.equal((await api(app, "GET", `/api/labels/${old.token}`, { token: w.owner.token })).status, 404);
    assert.equal((await api(app, "GET", `/api/labels/code/${old.code}`, { token: w.owner.token })).status, 404);
    assert.equal((await api(app, "GET", `/api/labels/${fresh.token}`, { token: w.owner.token })).status, 200);
    assert.equal((await api(app, "GET", `/api/labels/code/${fresh.code}`, { token: w.owner.token })).status, 200);
  });
});

test("resolve: owner, member who may see, member who may not, revoked and unknown all follow the visibility rules", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const shared = await labelOf(app, w.owner, w.shared);
    const hidden = await labelOf(app, w.owner, w.hidden);
    const unshared = await labelOf(app, w.owner, w.unshared);
    const get = (who: Person, label: { token: string }) => api(app, "GET", `/api/labels/${label.token}`, { token: who.token });

    const mine = await get(w.owner, shared);
    assert.equal(mine.status, 200);
    assert.equal(mine.json.box.id, w.shared);
    assert.equal(mine.json.box.mine, true);
    assert.equal((await get(w.owner, hidden)).json.box.id, w.hidden, "the owner can scan a private box");

    const seen = await get(w.friend, shared);
    assert.equal(seen.status, 200);
    assert.equal(seen.json.box.id, w.shared);
    assert.equal(seen.json.box.mine, false);

    const messages = new Set<string>();
    const refused = [await get(w.friend, hidden), await get(w.friend, unshared), await get(w.stranger, shared), await api(app, "GET", "/api/labels/not-a-token", { token: w.friend.token })];
    for (const res of refused) {
      assert.equal(res.status, 404);
      messages.add(res.json.error);
    }
    assert.equal(messages.size, 1, "one message for every kind of miss");
    await ok(app, "POST", `/api/boxes/${w.shared}/label/reprint`, { token: w.owner.token, status: 201 });
    const revoked = await get(w.friend, shared);
    assert.equal(revoked.status, 404);
    assert.equal(revoked.json.error, [...messages][0]);
    assert.equal((await api(app, "GET", `/api/labels/${shared.token}`)).status, 401);
  });
});

test("resolve by code: case, spaces and dashes are ignored, and the same visibility rules apply", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const shared = await labelOf(app, w.owner, w.shared);
    const hidden = await labelOf(app, w.owner, w.hidden);
    const typed = `${shared.code.slice(0, 3)}-${shared.code.slice(3)}`.toLowerCase();
    for (const form of [shared.code, shared.code.toLowerCase(), typed, ` ${shared.code.slice(0, 2)} ${shared.code.slice(2)} `]) {
      const res = await api(app, "GET", `/api/labels/code/${encodeURIComponent(form)}`, { token: w.friend.token });
      assert.equal(res.status, 200, form);
      assert.equal(res.json.box.id, w.shared);
    }
    const miss = await api(app, "GET", `/api/labels/code/${hidden.code}`, { token: w.friend.token });
    const unknown = await api(app, "GET", "/api/labels/code/ZZZZZZ", { token: w.friend.token });
    assert.equal(miss.status, 404);
    assert.equal(unknown.status, 404);
    assert.equal(miss.json.error, unknown.json.error);
    assert.equal((await api(app, "GET", `/api/labels/code/${hidden.code}`, { token: w.owner.token })).status, 200);
  });
});

test("code lookup is rate limited per person: 30 tries, then 429, and another person is not affected", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const label = await labelOf(app, w.owner, w.shared);
    for (let i = 0; i < 30; i += 1) assert.equal((await api(app, "GET", "/api/labels/code/ZZZZZZ", { token: w.stranger.token })).status, 404, `try ${i + 1}`);
    assert.equal((await api(app, "GET", "/api/labels/code/ZZZZZZ", { token: w.stranger.token })).status, 429);
    assert.equal((await api(app, "GET", `/api/labels/code/${label.code}`, { token: w.stranger.token })).status, 429, "even a right code waits");
    assert.equal((await api(app, "GET", `/api/labels/code/${label.code}`, { token: w.friend.token })).status, 200);
    assert.equal((await api(app, "GET", `/api/labels/${label.token}`, { token: w.stranger.token })).status, 404, "token lookups are not limited by the code limit");
    app.advance(11 * 60 * 1000);
    assert.equal((await api(app, "GET", "/api/labels/code/ZZZZZZ", { token: w.stranger.token })).status, 404, "the window ends");
  });
});

test("a deleted box takes its labels with it, and its token stops resolving", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const label = await labelOf(app, w.owner, w.hidden);
    await ok(app, "DELETE", `/api/boxes/${w.hidden}`, { token: w.owner.token });
    assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM box_labels WHERE box_id = ?").get(w.hidden)?.n, 0);
    assert.equal((await api(app, "GET", `/api/labels/${label.token}`, { token: w.owner.token })).status, 404);
  });
});
