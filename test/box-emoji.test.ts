import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openDb } from "../src/db.js";
import { api, ok, signUp, withApp } from "./http.js";

const hasColumn = (db: DatabaseSync) => (db.prepare("PRAGMA table_info(boxes)").all() as { name: string }[]).filter((c) => c.name === "emoji").length;

test("box emoji migration: an old boxes table gets the column once, old rows read as null", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loaner-emoji-"));
  try {
    const file = path.join(dir, "loaner.db");
    const first = openDb(file);
    first.prepare("INSERT INTO users (id, name, recovery_hash, created_at) VALUES ('u1', 'Olga', 'h1', 1)").run();
    first.prepare("INSERT INTO shelves (id, owner_id, name, position, created_at) VALUES ('s1', 'u1', 'Shelf', 0, 1)").run();
    first.exec("ALTER TABLE boxes DROP COLUMN emoji");
    first.prepare("INSERT INTO boxes (id, owner_id, shelf_id, name, position, created_at, updated_at) VALUES ('b1', 'u1', 's1', 'Old', 0, 1, 1)").run();
    assert.equal(hasColumn(first), 0, "the old table has no emoji column");
    first.close();
    for (let pass = 0; pass < 2; pass += 1) {
      const db = openDb(file);
      assert.equal(hasColumn(db), 1, `pass ${pass}`);
      assert.equal((db.prepare("SELECT emoji FROM boxes WHERE id = 'b1'").get() as { emoji: string | null }).emoji, null);
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("box emoji API: optional, one grapheme, create, patch, clear, absent keeps it", async () => {
  await withApp(async (app) => {
    const alice = await signUp(app, "Alice");
    const plain = await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Plain" } });
    assert.equal(plain.box.emoji, null);
    const camp = await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Camp", emoji: "\u{1F3D5}\uFE0F" } });
    assert.equal(camp.box.emoji, "\u{1F3D5}\uFE0F");

    // One grapheme can be several code points: a flag, a family, a skin tone.
    for (const emoji of ["\u{1F1E9}\u{1F1EA}", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}", "\u{1F44D}\u{1F3FD}", "\u{1F9F0}"]) {
      const made = await ok(app, "PATCH", `/api/boxes/${camp.box.id}`, { token: alice.token, body: { emoji } });
      assert.equal(made.box.emoji, emoji);
    }

    for (const emoji of ["\u{1F9F0}\u{1F3D5}", "ab", "\u{1F9F0} \u{1F3D5}", 5, true, ["\u{1F9F0}"]]) {
      assert.equal((await api(app, "POST", "/api/boxes", { token: alice.token, body: { name: "X", emoji } })).status, 400, `create ${JSON.stringify(emoji)}`);
      assert.equal((await api(app, "PATCH", `/api/boxes/${camp.box.id}`, { token: alice.token, body: { emoji } })).status, 400, `patch ${JSON.stringify(emoji)}`);
    }

    const renamed = await ok(app, "PATCH", `/api/boxes/${camp.box.id}`, { token: alice.token, body: { name: "Renamed" } });
    assert.equal(renamed.box.emoji, "\u{1F9F0}", "absent keeps the value");
    const cleared = await ok(app, "PATCH", `/api/boxes/${camp.box.id}`, { token: alice.token, body: { emoji: null } });
    assert.equal(cleared.box.emoji, null);
    await ok(app, "PATCH", `/api/boxes/${camp.box.id}`, { token: alice.token, body: { emoji: "\u{1F3D5}\uFE0F" } });
    const blank = await ok(app, "PATCH", `/api/boxes/${camp.box.id}`, { token: alice.token, body: { emoji: "  " } });
    assert.equal(blank.box.emoji, null, "blank clears it");
    const cellar = await ok(app, "GET", "/api/cellar", { token: alice.token });
    assert.ok(cellar.shelves.flatMap((s: { boxes: unknown[] }) => s.boxes).every((b: any) => "emoji" in b));
  });
});
