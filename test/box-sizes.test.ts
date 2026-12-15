import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openDb } from "../src/db.js";
import { BOX_SIZES, DEFAULT_SIZE, sizeOf } from "../src/boxes/sizes.js";
// @ts-expect-error plain browser module without types
import { BOX_SIZES as CLIENT_SIZES, DEFAULT_SIZE as CLIENT_DEFAULT } from "../public/boxes/sizes.js";
import { api, ok, signUp, withApp } from "./http.js";

const sizeColumn = (db: DatabaseSync) => (db.prepare("PRAGMA table_info(boxes)").all() as { name: string }[]).filter((c) => c.name === "size").length;

test("box sizes migration: an old boxes table gets the column once, old rows read as the default", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loaner-sizes-"));
  try {
    const file = path.join(dir, "loaner.db");
    const first = openDb(file);
    first.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Olga', 'h1', 1)").run();
    first.prepare("INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES ('s1', 'u1', 'Shelf', 0, 1)").run();
    first.exec("ALTER TABLE boxes DROP COLUMN size");
    first.prepare("INSERT INTO boxes (id, owner_id, shelf_id, name, position, created_at, updated_at) VALUES ('b1', 'u1', 's1', 'Old', 0, 1, 1)").run();
    assert.equal(sizeColumn(first), 0, "the old table has no size column");
    first.close();
    for (let pass = 0; pass < 2; pass += 1) {
      const db = openDb(file);
      assert.equal(sizeColumn(db), 1, `pass ${pass}`);
      const row = db.prepare("SELECT size FROM boxes WHERE id = 'b1'").get() as { size: string | null };
      assert.equal(row.size, null);
      assert.equal(sizeOf(row.size), "60x40x22");
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

type Size = { id: string; length: number; width: number; height: number };

test("box sizes: the server list has the 12 ids and equals the client list", () => {
  const client = CLIENT_SIZES as Size[];
  assert.equal(BOX_SIZES.length, 12);
  assert.equal(new Set(BOX_SIZES).size, 12);
  assert.deepEqual(BOX_SIZES, client.map((s) => s.id));
  assert.equal(DEFAULT_SIZE, CLIENT_DEFAULT);
  for (const s of client) assert.equal(s.id, `${s.length}x${s.width}x${s.height}`);
  assert.deepEqual([...new Set(client.map((s) => s.height))], [12, 17, 22, 32]);
});

test("box sizes API: default, create with a size, bad size 400, patch, absent keeps it", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const plain = await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Plain" } });
    assert.equal(plain.box.size, "60x40x22");
    const made = await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Small", size: "30x20x12" } });
    assert.equal(made.box.size, "30x20x12");
    for (const size of ["50x50x50", "", 3, null, "60x40x23"]) {
      assert.equal((await api(app, "POST", "/api/boxes", { token: alice.token, body: { name: "X", size } })).status, 400, String(size));
      assert.equal((await api(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { size } })).status, 400, `patch ${String(size)}`);
    }
    const patched = await ok(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { size: "40x30x32" } });
    assert.equal(patched.box.size, "40x30x32");
    const renamed = await ok(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { name: "Renamed" } });
    assert.equal(renamed.box.size, "40x30x32", "absent keeps the size");
    const read = await ok(app, "GET", `/api/boxes/${made.box.id}`, { token: alice.token });
    assert.equal(read.box.size, "40x30x32");
  });
});
