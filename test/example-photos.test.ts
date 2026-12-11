import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { openDb } from "../src/db.js";
import { seedExampleBox } from "../src/example/seed.js";
import { api, makeGroup, signUp, withApp } from "./http.js";

type Db = ReturnType<typeof openDb>;
const rows = (db: Db, sql: string, ...args: any[]): any[] => db.prepare(sql).all(...args) as any[];
const photoRows = (db: Db) => rows(db, "SELECT id, item_id FROM item_photos ORDER BY id");

test("example photos: each of the 6 inserts has one photo and a thumbnail no bigger than the full image", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const flat = await makeGroup(app, alice, "Flat");
    const shelf = (await api(app, "GET", `/api/groups/${flat.id}/shelf`, { token: alice.token })).json;
    const inserts = shelf.boxes[0].inserts;
    assert.equal(inserts.length, 6);
    for (const insert of inserts) {
      assert.equal(insert.photoIds.length, 1, insert.name);
      const base = `/api/items/${insert.id}/photos/${insert.photoIds[0]}`;
      const full = await api(app, "GET", base, { token: alice.token });
      const thumb = await api(app, "GET", `${base}?thumb=1`, { token: alice.token });
      assert.equal(thumb.status, 200);
      assert.match(thumb.type, /^image\/jpeg/);
      assert.ok(thumb.bytes.length <= full.bytes.length, insert.name);
    }
  });
});

/** A file db with one seeded group, put back into the state before photos existed, plus a user item with a photo and one without. */
function oldState(file: string): { userPhoto: Buffer } {
  const db = openDb(file);
  db.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Una', 'h1', 1)").run();
  db.prepare("INSERT INTO groups (id, name, invite_code, created_by, created_at, example_seeded_at) VALUES ('g1', 'G', 'AAAAAA', 'u1', 1, 1)").run();
  db.prepare("INSERT INTO memberships (group_id, user_id, joined_at) VALUES ('g1', 'u1', 1)").run();
  db.exec("BEGIN");
  seedExampleBox(db, "g1", "u1", 1000);
  db.exec("COMMIT");
  db.exec("DELETE FROM item_photos; UPDATE items SET example_photo_at = NULL");
  const item = db.prepare("INSERT INTO items (id, owner_id, name, note, available, lendable, created_at, updated_at) VALUES (?, 'u1', ?, '', 1, 1, 5, 5)");
  item.run("mine", "Saw");
  item.run("plain", "Drill");
  const userPhoto = Buffer.from("not-a-real-jpeg-but-mine");
  db.prepare("INSERT INTO item_photos (id, item_id, position, photo, photo_type, created_at) VALUES ('up', 'mine', 0, ?, 'image/jpeg', 5)").run(userPhoto);
  db.close();
  return { userPhoto };
}

function withTempDb(fn: (file: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "example-photos-"));
  try {
    fn(path.join(dir, "app.db"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("example photos backfill: adds photos once, leaves user items alone, is idempotent", () => {
  withTempDb((file) => {
    const { userPhoto } = oldState(file);
    const first = openDb(file);
    const example = rows(first, "SELECT id FROM items WHERE is_example = 1");
    assert.equal(example.length, 6);
    for (const item of example) assert.equal(rows(first, "SELECT id FROM item_photos WHERE item_id = ?", item.id).length, 1);
    assert.ok(example.every((item) => rows(first, "SELECT example_photo_at AS at FROM items WHERE id = ?", item.id)[0].at !== null));
    const kept = rows(first, "SELECT photo FROM item_photos WHERE id = 'up'")[0].photo;
    assert.deepEqual(Buffer.from(kept), userPhoto);
    assert.equal(rows(first, "SELECT id FROM item_photos WHERE item_id = 'plain'").length, 0);
    assert.equal(rows(first, "SELECT example_photo_at AS at FROM items WHERE id IN ('mine', 'plain') AND example_photo_at IS NOT NULL").length, 0);
    const before = photoRows(first);
    first.close();
    const second = openDb(file);
    assert.deepEqual(photoRows(second), before);
    second.close();
  });
});

test("example photos backfill: a photo the owner removed does not come back", () => {
  withTempDb((file) => {
    oldState(file);
    const first = openDb(file);
    const tent = rows(first, "SELECT id FROM items WHERE name = 'Tent' AND is_example = 1")[0].id;
    first.prepare("DELETE FROM item_photos WHERE item_id = ?").run(tent);
    first.close();
    const second = openDb(file);
    assert.equal(rows(second, "SELECT id FROM item_photos WHERE item_id = ?", tent).length, 0);
    assert.equal(photoRows(second).length, 6 - 1 + 1, "the other five and the user photo");
    second.close();
  });
});
