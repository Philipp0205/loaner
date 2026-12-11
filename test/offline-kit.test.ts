import assert from "node:assert/strict";
import test from "node:test";

// The kit scripts are plain scripts that only touch window.AppKit, so node runs them with a minimal fake window.
const listeners = new Map<string, Function[]>();
(globalThis as any).window = {
  addEventListener: (type: string, fn: Function) => listeners.set(type, [...(listeners.get(type) || []), fn]),
  removeEventListener: () => {},
};
await import(new URL("../public/kit-staging/offline/ak-offline.js", import.meta.url).href);
await import(new URL("../public/kit-staging/offline/ak-offline-status.js", import.meta.url).href);
const kit = (globalThis as any).window.AppKit;
const { classify, delayFor, nextSeq } = kit.offline.pure as {
  classify: (s: number) => string;
  delayFor: (n: number, d?: number[]) => number;
  nextSeq: (r: { seq: number }[]) => number;
};

const rec = (path: string) => ({ method: "PUT", path, body: {} });

/** An outbox over a memory store whose send() answers from a script and remembers what it was given. */
function make(statuses: number[], extra: Record<string, unknown> = {}) {
  const sent: { path: string; key: string }[] = [];
  const net = kit.offline.createNet();
  const log = { conflicts: [] as string[], drained: [] as number[] };
  const box = kit.offline.outbox({
    store: kit.offline.memoryStore(),
    net,
    send: async (r: any) => {
      sent.push({ path: r.path, key: r.key });
      return statuses.length ? statuses.shift() : 200;
    },
    onConflict: (r: any) => log.conflicts.push(r.path),
    onDrained: (n: number) => log.drained.push(n),
    ...extra,
  });
  return { box, sent, net, log };
}

test("offline kit: classify maps statuses and delayFor backs off and repeats the last delay", () => {
  for (const s of [200, 201, 204]) assert.equal(classify(s), "done", String(s));
  for (const s of [0, 401, 408, 429, 500, 503]) assert.equal(classify(s), "retry", String(s));
  for (const s of [400, 403, 404, 409, 422]) assert.equal(classify(s), "conflict", String(s));
  assert.deepEqual([1, 2, 3, 9].map((n) => delayFor(n)), [5000, 15000, 60000, 60000]);
  assert.equal(delayFor(1, [10, 20]), 10);
  assert.equal(nextSeq([]), 1);
  assert.equal(nextSeq([{ seq: 4 }, { seq: 2 }]), 5);
});

test("offline kit: the memory store keeps numeric keys in order and returns copies", async () => {
  const store = kit.offline.memoryStore();
  await store.put("s", 10, { n: "ten" });
  await store.put("s", 2, { n: "two" });
  assert.deepEqual((await store.all("s")).map((row: any) => row.key), [2, 10]);
  const got = await store.get("s", 2);
  got.n = "changed";
  assert.equal((await store.get("s", 2)).n, "two");
  assert.equal(await store.get("s", 99), null);
  await store.del("s", 2);
  assert.equal((await store.all("s")).length, 1);
  await store.clear();
  assert.deepEqual(await store.all("s"), []);
});

test("offline kit: without IndexedDB the store resolves to null and [] instead of throwing", async () => {
  const store = kit.offline.store("none", ["a"]);
  assert.equal(await store.get("a", "k"), null);
  assert.equal(await store.put("a", "k", 1), null);
  assert.deepEqual(await store.all("a"), []);
});

test("offline kit: records keep their order, each with its own idempotency key", async () => {
  const { box, sent } = make([]);
  await Promise.all([box.add(rec("/a")), box.add(rec("/b")), box.add(rec("/c"))]);
  const list = await box.list();
  assert.deepEqual(list.map((r: any) => [r.seq, r.path, r.tries]), [[1, "/a", 0], [2, "/b", 0], [3, "/c", 0]]);
  assert.equal(new Set(list.map((r: any) => r.key)).size, 3);
  const result = await box.drain();
  assert.deepEqual(sent.map((s) => s.path), ["/a", "/b", "/c"]);
  assert.deepEqual(result, { sent: 3, conflicts: 0, left: 0 });
});

test("offline kit: a retry keeps the same key, counts a try and stops the queue", async () => {
  const timers: number[] = [];
  const realSet = globalThis.setTimeout;
  (globalThis as any).setTimeout = (_fn: unknown, ms: number) => { timers.push(ms); return 0; };
  try {
    const { box, sent, log } = make([0, 200, 200]);
    await box.add(rec("/a"));
    await box.add(rec("/b"));
    const first = await box.drain();
    assert.deepEqual(first, { sent: 0, conflicts: 0, left: 2 });
    assert.deepEqual(sent.map((s) => s.path), ["/a"], "the queue stops at the failed record");
    assert.deepEqual(timers, [5000]);
    assert.equal((await box.list())[0].tries, 1);
    const again = await box.drain();
    assert.deepEqual(again, { sent: 2, conflicts: 0, left: 0 });
    assert.equal(sent[1].key, sent[0].key, "the retry sends the same idempotency key");
    assert.deepEqual(sent.map((s) => s.path), ["/a", "/a", "/b"]);
    assert.deepEqual(log.drained, [2]);
  } finally {
    globalThis.setTimeout = realSet;
  }
});

test("offline kit: delays grow 5 s, 15 s, 60 s with each failed try", async () => {
  const timers: number[] = [];
  const realSet = globalThis.setTimeout;
  (globalThis as any).setTimeout = (_fn: unknown, ms: number) => { timers.push(ms); return 0; };
  try {
    const { box } = make([500, 503, 0, 0]);
    await box.add(rec("/a"));
    for (let i = 0; i < 4; i++) await box.drain();
    assert.deepEqual(timers, [5000, 15000, 60000, 60000]);
  } finally {
    globalThis.setTimeout = realSet;
  }
});

test("offline kit: a conflict drops the record, calls onConflict and goes on", async () => {
  const { box, sent, log } = make([409, 200]);
  await box.add(rec("/a"));
  await box.add(rec("/b"));
  const result = await box.drain();
  assert.deepEqual(result, { sent: 1, conflicts: 1, left: 0 });
  assert.deepEqual(sent.map((s) => s.path), ["/a", "/b"]);
  assert.deepEqual(log.conflicts, ["/a"]);
  assert.deepEqual(log.drained, [2]);
});

test("offline kit: a custom classify decides what is a conflict", async () => {
  const { box, log } = make([418], { classify: (s: number) => (s === 418 ? "conflict" : "done") });
  await box.add(rec("/a"));
  assert.equal((await box.drain()).conflicts, 1);
  assert.deepEqual(log.conflicts, ["/a"]);
});

test("offline kit: only one drain runs at a time", async () => {
  let release: (s: number) => void = () => {};
  let calls = 0;
  const box = kit.offline.outbox({
    store: kit.offline.memoryStore(),
    net: kit.offline.createNet(),
    send: () => { calls++; return new Promise<number>((resolve) => { release = resolve; }); },
  });
  await box.add(rec("/a"));
  const one = box.drain();
  const two = box.drain();
  assert.equal(one, two, "a second call returns the running drain");
  await new Promise((resolve) => setImmediate(resolve));
  release(200);
  await one;
  assert.equal(calls, 1);
  assert.equal(await box.count(), 0);
});

test("offline kit: nothing is sent while the net is offline, and the queue stays", async () => {
  const { box, sent, net } = make([]);
  await box.add(rec("/a"));
  net.markOffline();
  assert.deepEqual(await box.drain(), { sent: 0, conflicts: 0, left: 1 });
  assert.equal(sent.length, 0);
  net.markOnline();
  assert.equal((await box.drain()).sent, 1);
});

test("offline kit: the net tells its listeners only when the state changes", () => {
  const net = kit.offline.createNet();
  const seen: boolean[] = [];
  const off = net.on((value: boolean) => seen.push(value));
  net.markOffline();
  net.markOffline();
  net.markOnline();
  off();
  net.markOffline();
  assert.deepEqual(seen, [true, false]);
});

test("offline kit: the outbox tells its listeners the count after every add and delete", async () => {
  const { box } = make([]);
  const counts: number[] = [];
  box.on((n: number) => counts.push(n));
  await box.add(rec("/a"));
  await box.add(rec("/b"));
  await box.drain();
  assert.deepEqual(counts, [1, 2, 1, 0]);
});

test("offline status: the text joins offline and pending, shows synced, and hides otherwise", () => {
  const { textFor } = kit.offlineStatus.pure;
  const copy = kit.offlineStatus.COPY;
  assert.equal(textFor({ offline: true, count: 0, synced: false }, copy), "Offline");
  assert.equal(textFor({ offline: false, count: 1, synced: false }, copy), "1 change waiting to sync");
  assert.equal(textFor({ offline: true, count: 2, synced: false }, copy), "Offline \u00b7 2 changes waiting to sync");
  assert.equal(textFor({ offline: false, count: 0, synced: true }, copy), "All changes synced");
  assert.equal(textFor({ offline: false, count: 0, synced: false }, copy), "");
  assert.equal(textFor({ offline: true, count: 0, synced: false }, { ...copy, offline: "Sin conexion" }), "Sin conexion");
});
