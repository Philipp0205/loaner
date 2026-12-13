import assert from "node:assert/strict";
import test from "node:test";
import { isTopLevel, placementFor, placementProblem, toContents, type InsertFacts, type PlacementInput } from "../src/boxes/contents.js";
import { includedInserts } from "../src/loans/store.js";
import { api, joinWith, makeBareGroup, makeItem, ok, signUp, withApp, type AppCtx } from "./http.js";

const facts = (extra: Partial<InsertFacts> = {}): InsertFacts => ({ id: "ins", owner_id: "me", box_id: "b1", insert_id: null, ...extra });
const input = (extra: Partial<PlacementInput> = {}): PlacementInput => ({ ownerId: "me", boxId: "b1", insertId: "ins", insert: facts(), ...extra });

test("placement: no insert is always fine, loose in a box or out of any box", () => {
  assert.equal(placementProblem({ ownerId: "me", boxId: "b1", insertId: null, insert: undefined }), null);
  assert.equal(placementProblem({ ownerId: "me", boxId: null, insertId: null, insert: undefined }), null);
});

test("placement: an insert of the same box and owner is accepted", () => {
  assert.equal(placementProblem(input()), null);
});

test("placement: insertId needs a box", () => {
  assert.deepEqual(placementProblem(input({ boxId: null })), { status: 400, message: "insertId needs boxId" });
});

test("placement: an unknown insert or another owner's insert is a 404", () => {
  assert.equal(placementProblem(input({ insert: undefined }))?.status, 404);
  assert.equal(placementProblem(input({ insert: facts({ owner_id: "other" }) }))?.status, 404);
});

test("placement: the insert must be in the same box", () => {
  assert.equal(placementProblem(input({ insert: facts({ box_id: "b2" }) }))?.status, 400);
  assert.equal(placementProblem(input({ insert: facts({ box_id: null }) }))?.status, 400);
});

test("placement: one level only, an item inside an insert cannot hold items", () => {
  const problem = placementProblem(input({ insert: facts({ insert_id: "other" }) }));
  assert.equal(problem?.status, 400);
  assert.match(problem?.message ?? "", /inside an insert/);
});

test("placement: an item cannot go inside itself, nor can an insert that holds items go inside one", () => {
  assert.match(placementProblem(input({ selfId: "ins" }))?.message ?? "", /itself/);
  assert.match(placementProblem(input({ selfId: "x", selfHoldsItems: true }))?.message ?? "", /holds items/);
  assert.equal(placementProblem(input({ selfId: "x", selfHoldsItems: false })), null);
});

test("placement: an item that holds items can still go loose into a box", () => {
  assert.equal(placementProblem({ ownerId: "me", boxId: "b1", insertId: null, insert: undefined, selfId: "x", selfHoldsItems: true }), null);
});

test("cascade on move: in a box or insert the item takes the box's shelf, loose it keeps its own", () => {
  const box = { id: "b1", shelf_id: "s9" };
  assert.deepEqual(placementFor(box, null, "s1"), { box_id: "b1", shelf_id: "s9", insert_id: null });
  assert.deepEqual(placementFor(box, "ins", "s1"), { box_id: "b1", shelf_id: "s9", insert_id: "ins" });
  assert.deepEqual(placementFor(null, "ins", "s1"), { box_id: null, shelf_id: "s1", insert_id: null });
});

test("hidden-from-loose rule: only items with no insert are top level", () => {
  const rows = [{ id: "a", insert_id: null }, { id: "b", insert_id: "a" }];
  assert.deepEqual(rows.filter(isTopLevel).map((r) => r.id), ["a"]);
});

test("contents list: id, name, photo, lendable and mine", () => {
  const list = toContents([{ id: "a", name: "Pegs", has_photo: 1, lendable: 0, owner_id: "me" }, { id: "b", name: "Rope", has_photo: 0, lendable: 1, owner_id: "you" }], "me");
  assert.deepEqual(list, [
    { id: "a", name: "Pegs", hasPhoto: true, lendable: false, mine: true },
    { id: "b", name: "Rope", hasPhoto: false, lendable: true, mine: false },
  ]);
});

/** Alice has a lendable box shared with Flat holding a tray (insert), a lendable and a private item inside the tray. Bob is in Flat. */
async function world(app: AppCtx) {
  const alice = await signUp(app, "Alice");
  const bob = await signUp(app, "Bob");
  const flat = await makeBareGroup(app, alice, "Flat");
  await joinWith(app, bob, flat.inviteCode);
  const box = (await ok(app, "POST", "/api/boxes", { token: alice.token, status: 201, body: { name: "Camping", lendable: true, groupIds: [flat.id] } })).box.id as string;
  const mk = (body: Record<string, unknown>) => ok(app, "POST", "/api/items", { token: alice.token, status: 201, body: { groupIds: [flat.id], lendable: true, ...body } }).then((json) => json.item.id as string);
  const tray = await mk({ name: "Tray", boxId: box });
  const pegs = await mk({ name: "Pegs", boxId: box, insertId: tray });
  const secret = await mk({ name: "Secret", boxId: box, insertId: tray, lendable: false, groupIds: [] });
  return { alice, bob, flat, box, tray, pegs, secret, mk };
}

const row = (app: AppCtx, id: string) => app.db.prepare("SELECT shelf_id, box_id, insert_id FROM items WHERE id = ?").get(id) as { shelf_id: string; box_id: string | null; insert_id: string | null };

test("box contents api: POST creates the item in place and it takes the box's shelf", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const boxShelf = (app.db.prepare("SELECT shelf_id FROM boxes WHERE id = ?").get(w.box) as { shelf_id: string }).shelf_id;
    assert.deepEqual({ ...row(app, w.tray) }, { shelf_id: boxShelf, box_id: w.box, insert_id: null });
    assert.deepEqual({ ...row(app, w.pegs) }, { shelf_id: boxShelf, box_id: w.box, insert_id: w.tray });
    const loose = await w.mk({ name: "Loose in box", boxId: w.box });
    assert.equal(row(app, loose).insert_id, null);
  });
});

test("box contents api: POST rejects bad placements", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const post = (body: Record<string, unknown>, token = w.alice.token) => api(app, "POST", "/api/items", { token, body: { name: "X", ...body } });
    assert.equal((await post({ insertId: w.tray })).status, 400, "insertId needs boxId");
    assert.equal((await post({ boxId: w.box, insertId: w.pegs })).status, 400, "one level only");
    assert.equal((await post({ boxId: w.box, insertId: "nope" })).status, 404);
    assert.equal((await post({ boxId: "nope" })).status, 404);
    assert.equal((await post({ boxId: w.box }, w.bob.token)).status, 404, "not his box");
    assert.equal((await post({ boxId: 5 })).status, 400);
    const other = (await ok(app, "POST", "/api/boxes", { token: w.alice.token, status: 201, body: { name: "Other" } })).box.id as string;
    assert.equal((await post({ boxId: other, insertId: w.tray })).status, 400, "insert is in another box");
    const bobBox = (await ok(app, "POST", "/api/boxes", { token: w.bob.token, status: 201, body: { name: "Bob" } })).box.id as string;
    assert.equal((await post({ boxId: bobBox, insertId: w.tray }, w.bob.token)).status, 404, "not his insert");
  });
});

test("box contents api: the old POST then PUT flow still works", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const item = await makeItem(app, w.alice, [w.flat.id]);
    await ok(app, "PUT", `/api/items/${item}/box`, { token: w.alice.token, body: { boxId: w.box } });
    assert.deepEqual([row(app, item).box_id, row(app, item).insert_id], [w.box, null]);
  });
});

test("box contents api: PUT moves into an insert, out of it, and checks the rules", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const item = await makeItem(app, w.alice, [w.flat.id]);
    const put = (id: string, body: Record<string, unknown>) => api(app, "PUT", `/api/items/${id}/box`, { token: w.alice.token, body });
    assert.equal((await put(item, { boxId: w.box, insertId: w.tray })).status, 200);
    assert.deepEqual([row(app, item).box_id, row(app, item).insert_id], [w.box, w.tray]);
    assert.equal((await put(item, { boxId: w.box })).status, 200, "same box, loose");
    assert.equal(row(app, item).insert_id, null);
    assert.equal((await put(item, { boxId: w.box, insertId: item })).status, 400, "not inside itself");
    assert.equal((await put(w.tray, { boxId: w.box, insertId: w.pegs })).status, 400, "not inside something inside an insert");
    assert.equal((await put(w.tray, { boxId: w.box, insertId: item })).status, 400, "an insert that holds items cannot nest");
    assert.equal((await put(item, { boxId: null, insertId: w.tray })).status, 400);
    await ok(app, "PUT", `/api/items/${w.pegs}/box`, { token: w.alice.token, body: { boxId: null } });
    assert.equal(row(app, w.pegs).insert_id, null, "taking out clears insert_id");
  });
});

test("box contents api: moving an insert moves its items, and the idempotency key still dedupes", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const second = (await ok(app, "POST", "/api/boxes", { token: w.alice.token, status: 201, body: { name: "Garage" } })).box.id as string;
    const key = { "idempotency-key": "move-tray-0001" };
    const body = { boxId: second, expectBoxId: w.box };
    const first = await api(app, "PUT", `/api/items/${w.tray}/box`, { token: w.alice.token, body, headers: key });
    assert.equal(first.status, 200);
    const target = (app.db.prepare("SELECT shelf_id FROM boxes WHERE id = ?").get(second) as { shelf_id: string }).shelf_id;
    for (const id of [w.pegs, w.secret]) assert.deepEqual({ ...row(app, id) }, { shelf_id: target, box_id: second, insert_id: w.tray });
    const again = await api(app, "PUT", `/api/items/${w.tray}/box`, { token: w.alice.token, body, headers: key });
    assert.equal(again.status, 200, "a repeat gets the stored reply");
    await ok(app, "PUT", `/api/items/${w.tray}/box`, { token: w.alice.token, body: { boxId: null } });
    assert.deepEqual([row(app, w.pegs).box_id, row(app, w.pegs).insert_id], [null, w.tray], "taking the insert out takes its items along");
  });
});

test("box contents api: deleting an insert makes its items loose in the box", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    await ok(app, "DELETE", `/api/items/${w.tray}`, { token: w.alice.token });
    for (const id of [w.pegs, w.secret]) assert.deepEqual([row(app, id).box_id, row(app, id).insert_id], [w.box, null]);
    const page = (await ok(app, "GET", `/api/boxes/${w.box}`, { token: w.alice.token })).box;
    assert.deepEqual(page.inserts.map((i: any) => i.id).sort(), [w.pegs, w.secret].sort());
  });
});

test("box contents api: the box page lists only top-level inserts with contents, by visibility", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const mine = (await ok(app, "GET", `/api/boxes/${w.box}`, { token: w.alice.token })).box;
    assert.deepEqual(mine.inserts.map((i: any) => i.id), [w.tray]);
    assert.equal(mine.count, 1);
    assert.deepEqual(mine.inserts[0].contents.map((c: any) => c.id).sort(), [w.pegs, w.secret].sort());
    assert.deepEqual(mine.inserts[0].contents.find((c: any) => c.id === w.pegs), { id: w.pegs, name: "Pegs", hasPhoto: false, lendable: true, mine: true });
    const seen = (await ok(app, "GET", `/api/boxes/${w.box}`, { token: w.bob.token })).box;
    assert.deepEqual(seen.inserts[0].contents.map((c: any) => c.id), [w.pegs], "private items stay hidden");
    assert.equal(seen.inserts[0].contents[0].mine, false);
  });
});

test("box contents api: items inside an insert are not loose in the Cellar or on the group Shelf", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const cellar = (await ok(app, "GET", "/api/cellar", { token: w.alice.token })).shelves;
    assert.deepEqual(cellar.flatMap((s: any) => s.inserts), []);
    assert.deepEqual(cellar.flatMap((s: any) => s.boxes.flatMap((b: any) => b.inserts.map((i: any) => i.id))), [w.tray]);
    await ok(app, "PUT", `/api/items/${w.tray}/box`, { token: w.alice.token, body: { boxId: null } });
    const after = (await ok(app, "GET", "/api/cellar", { token: w.alice.token })).shelves;
    assert.deepEqual(after.flatMap((s: any) => s.inserts.map((i: any) => i.id)), [w.tray], "only the insert is loose");
    await ok(app, "PUT", `/api/items/${w.tray}/box`, { token: w.alice.token, body: { boxId: w.box } });
    const shelf = await ok(app, "GET", `/api/groups/${w.flat.id}/shelf`, { token: w.bob.token });
    assert.deepEqual(shelf.loose, [], "no Loose stuff");
    assert.deepEqual(shelf.boxes[0].inserts.map((i: any) => i.id), [w.tray]);
  });
});

test("box contents api: item JSON has insertId and contents", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const pegs = (await ok(app, "GET", `/api/items/${w.pegs}`, { token: w.bob.token })).item;
    assert.equal(pegs.insertId, w.tray);
    assert.deepEqual(pegs.contents, []);
    const tray = (await ok(app, "GET", `/api/items/${w.tray}`, { token: w.alice.token })).item;
    assert.equal(tray.insertId, null);
    assert.deepEqual(tray.contents.map((c: any) => c.id).sort(), [w.pegs, w.secret].sort());
    const theirs = (await ok(app, "GET", `/api/items/${w.tray}`, { token: w.bob.token })).item;
    assert.deepEqual(theirs.contents.map((c: any) => c.id), [w.pegs]);
  });
});

test("box contents api: a whole-box loan counts only top-level inserts", async () => {
  await withApp(async (app) => {
    const w = await world(app);
    const included = includedInserts(app.ctx, w.box, w.bob.id, "2026-06-02", "2026-06-03");
    assert.deepEqual(included.map((i) => i.id), [w.tray]);
  });
});
