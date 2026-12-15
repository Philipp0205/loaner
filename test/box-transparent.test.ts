import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openDb } from "../src/db.js";
// @ts-expect-error plain browser module without types
import { crateSvg } from "../public/boxes/crate.js";
import { api, ok, signUp, withApp } from "./http.js";

const hasColumn = (db: DatabaseSync) => (db.prepare("PRAGMA table_info(boxes)").all() as { name: string }[]).filter((c) => c.name === "transparent").length;

test("box transparent migration: an old boxes table gets the column once, old rows read as null", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loaner-clear-"));
  try {
    const file = path.join(dir, "loaner.db");
    const first = openDb(file);
    first.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Olga', 'h1', 1)").run();
    first.prepare("INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES ('s1', 'u1', 'Shelf', 0, 1)").run();
    first.exec("ALTER TABLE boxes DROP COLUMN transparent");
    first.prepare("INSERT INTO boxes (id, owner_id, shelf_id, name, position, created_at, updated_at) VALUES ('b1', 'u1', 's1', 'Old', 0, 1, 1)").run();
    assert.equal(hasColumn(first), 0, "the old table has no transparent column");
    first.close();
    for (let pass = 0; pass < 2; pass += 1) {
      const db = openDb(file);
      assert.equal(hasColumn(db), 1, `pass ${pass}`);
      assert.equal((db.prepare("SELECT transparent FROM boxes WHERE id = 'b1'").get() as { transparent: number | null }).transparent, null);
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("box transparent API: default false, create, bad value 400, patch, absent keeps it", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const plain = await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Plain" } });
    assert.equal(plain.box.transparent, false);
    const made = await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Clear", transparent: true } });
    assert.equal(made.box.transparent, true);
    for (const transparent of ["yes", 1, 0, null, "true"]) {
      assert.equal((await api(app, "POST", "/api/boxes", { token: alice.token, body: { name: "X", transparent } })).status, 400, String(transparent));
      assert.equal((await api(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { transparent } })).status, 400, `patch ${String(transparent)}`);
    }
    const renamed = await ok(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { name: "Renamed" } });
    assert.equal(renamed.box.transparent, true, "absent keeps the value");
    const off = await ok(app, "PATCH", `/api/boxes/${made.box.id}`, { token: alice.token, body: { transparent: false } });
    assert.equal(off.box.transparent, false);
    const read = await ok(app, "GET", `/api/boxes/${made.box.id}`, { token: alice.token });
    assert.equal(read.box.transparent, false);
  });
});

test("crateSvg: opaque output has no clear parts, transparent draws bins and a thin shell", () => {
  const norm = (s: string) => s.replace(/c\d+/g, "cN");
  const opaque = crateSvg({ color: "blue", name: "A", count: 3 });
  assert.equal(norm(crateSvg({ color: "blue", name: "A", count: 3, transparent: false })), norm(opaque));
  assert.ok(!opaque.includes("clear-bin"));
  const clear = crateSvg({ color: "blue", name: "A", count: 3, transparent: true });
  assert.equal((clear.match(/class="clear-bin"/g) || []).length, 3);
  assert.ok(clear.includes("#fbfaf5"), "the label stays cream");
});
