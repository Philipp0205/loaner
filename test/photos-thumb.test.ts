import assert from "node:assert/strict";
import test from "node:test";
import jpeg from "jpeg-js";
import { api, joinWith, makeGroup, makeItem, ok, signUp, TINY_PNG, withApp } from "./http.js";

/** A 1200x1000 JPEG with a gradient, so it has some size. */
function bigJpeg(): Buffer {
  const data = Buffer.alloc(1200 * 1000 * 4, 255);
  for (let i = 0; i < data.length; i += 4) data[i] = (i / 4) % 256;
  return jpeg.encode({ width: 1200, height: 1000, data }, 90).data;
}

async function setup(app: Parameters<Parameters<typeof withApp>[0]>[0]) {
  const owner = await signUp(app, "Olga");
  const friend = await signUp(app, "Fred");
  const stranger = await signUp(app, "Otto");
  const group = await makeGroup(app, owner, "Flat");
  await joinWith(app, friend, group.inviteCode);
  const id = await makeItem(app, owner, [group.id]);
  return { owner, friend, stranger, id };
}

const upload = (app: { port: number }, token: string, id: string, raw: Buffer, contentType = "image/jpeg") =>
  api(app, "POST", `/api/items/${id}/photos`, { token, raw, contentType });

type Row = { thumb: Uint8Array | null; thumb_type: string | null };
const rowOf = (app: { db: import("node:sqlite").DatabaseSync }, pid: string) =>
  app.db.prepare("SELECT thumb, thumb_type FROM item_photos WHERE id = ?").get(pid) as unknown as Row;

test("the thumbnail route returns a smaller JPEG within 480 px", async () => {
  await withApp(async (app) => {
    const { owner, friend, id } = await setup(app);
    const full = bigJpeg();
    const pid = (await upload(app, owner.token, id, full)).json.id;
    const thumb = await api(app, "GET", `/api/items/${id}/photos/${pid}?thumb=1`, { token: friend.token });
    assert.equal(thumb.status, 200);
    assert.equal(thumb.type, "image/jpeg");
    assert.ok(thumb.bytes.length < full.length);
    const decoded = jpeg.decode(thumb.bytes);
    assert.equal(Math.max(decoded.width, decoded.height), 480);
    const legacy = await api(app, "GET", `/api/items/${id}/photo?thumb=1`, { token: owner.token });
    assert.deepEqual(legacy.bytes, thumb.bytes);
    const fullAgain = await api(app, "GET", `/api/items/${id}/photos/${pid}`, { token: owner.token });
    assert.deepEqual(fullAgain.bytes, full, "without thumb=1 the full photo is served");
  });
});

test("an upload stores a thumbnail, and a replacement replaces it", async () => {
  await withApp(async (app) => {
    const { owner, id } = await setup(app);
    const pid = (await upload(app, owner.token, id, bigJpeg())).json.id;
    const before = rowOf(app, pid);
    assert.ok(before.thumb && before.thumb.length > 0);
    assert.equal(before.thumb_type, "image/jpeg");
    const small = jpeg.encode({ width: 40, height: 30, data: Buffer.alloc(40 * 30 * 4, 90) }, 80).data;
    await ok(app, "PUT", `/api/items/${id}/photo`, { token: owner.token, raw: small, contentType: "image/jpeg" });
    const after = rowOf(app, pid);
    assert.ok(after.thumb);
    assert.notDeepEqual(Buffer.from(after.thumb), Buffer.from(before.thumb));
    assert.equal(jpeg.decode(after.thumb).width, 40);
  });
});

test("an old photo without a stored thumbnail gets one on the first request", async () => {
  await withApp(async (app) => {
    const { owner, id } = await setup(app);
    const pid = (await upload(app, owner.token, id, bigJpeg())).json.id;
    app.db.prepare("UPDATE item_photos SET thumb = NULL, thumb_type = NULL WHERE id = ?").run(pid);
    const res = await api(app, "GET", `/api/items/${id}/photos/${pid}?thumb=1`, { token: owner.token });
    assert.equal(res.type, "image/jpeg");
    assert.equal(Math.max(jpeg.decode(res.bytes).width, 480), 480);
    assert.deepEqual(Buffer.from(rowOf(app, pid).thumb!), res.bytes, "stored for next time");
  });
});

test("a photo that cannot be thumbnailed is served in full", async () => {
  await withApp(async (app) => {
    const { owner, id } = await setup(app);
    const pid = (await upload(app, owner.token, id, TINY_PNG, "image/png")).json.id;
    assert.equal(rowOf(app, pid).thumb, null);
    const res = await api(app, "GET", `/api/items/${id}/photos/${pid}?thumb=1`, { token: owner.token });
    assert.equal(res.status, 200);
    assert.equal(res.type, "image/png");
    assert.deepEqual(res.bytes, TINY_PNG);
  });
});

test("a stranger gets 404 for the thumbnail, like the full photo", async () => {
  await withApp(async (app) => {
    const { owner, stranger, id } = await setup(app);
    const pid = (await upload(app, owner.token, id, bigJpeg())).json.id;
    for (const path of [`/api/items/${id}/photos/${pid}?thumb=1`, `/api/items/${id}/photo?thumb=1`, `/api/items/${id}/photos/${pid}`]) {
      assert.equal((await api(app, "GET", path, { token: stranger.token })).status, 404, path);
    }
  });
});

test("photo bytes carry an ETag and If-None-Match gets a 304, for full photos and thumbnails", async () => {
  await withApp(async (app) => {
    const { owner, id } = await setup(app);
    const pid = (await upload(app, owner.token, id, bigJpeg())).json.id;
    for (const path of [`/api/items/${id}/photos/${pid}`, `/api/items/${id}/photos/${pid}?thumb=1`]) {
      const first = await fetch(`http://127.0.0.1:${app.port}${path}`, { headers: { authorization: `Bearer ${owner.token}` } });
      const etag = first.headers.get("etag");
      assert.ok(etag, path);
      assert.equal(first.headers.get("cache-control"), "private, no-cache");
      await first.arrayBuffer();
      const again = await api(app, "GET", path, { token: owner.token, headers: { "if-none-match": etag } });
      assert.equal(again.status, 304, path);
      assert.equal(again.bytes.length, 0);
    }
    const full = await fetch(`http://127.0.0.1:${app.port}/api/items/${id}/photos/${pid}`, { headers: { authorization: `Bearer ${owner.token}` } });
    const thumb = await fetch(`http://127.0.0.1:${app.port}/api/items/${id}/photos/${pid}?thumb=1`, { headers: { authorization: `Bearer ${owner.token}` } });
    assert.notEqual(full.headers.get("etag"), thumb.headers.get("etag"));
    await full.arrayBuffer();
    await thumb.arrayBuffer();
  });
});
