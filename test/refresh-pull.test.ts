import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error plain browser module without types
import { createPullRefresh } from "../public/refresh/pull.js";

/** Binds a pull with a fake kit and returns the onRefresh the kit would call. Calls are logged in order. */
function setup(opts: { hash?: string; updates?: (log: string[]) => any; refreshAll?: (log: string[]) => Promise<void> } = {}) {
  const log: string[] = [];
  const g = globalThis as any;
  g.document = { addEventListener() {}, removeEventListener() {} };
  let run: () => Promise<void> = async () => {};
  g.window = { AppKit: { pullToRefresh: (o: any) => { run = o.onRefresh; return { destroy() {} }; } } };
  const pull = createPullRefresh({
    refreshAll: opts.refreshAll ? () => opts.refreshAll!(log) : async () => { log.push("all"); },
    refreshShared: async () => { log.push("shared"); },
    hash: () => opts.hash ?? "#/shelf",
    onError: () => log.push("error"),
    updates: opts.updates?.(log),
  });
  pull.bind();
  return { log, run: () => run() };
}

const fakeUpdates = (check: () => Promise<boolean>) => (log: string[]) => ({
  checkNow: async (o: unknown) => { log.push(`check ${JSON.stringify(o)}`); return check(); },
  holdReload: () => { log.push("hold"); return () => log.push("release"); },
});

test("without updates a pull refreshes as before", async () => {
  const { log, run } = setup();
  await run();
  assert.deepEqual(log, ["all"]);
});

test("a pull forces an update check, holds the reload, and releases it after both settle", async () => {
  const { log, run } = setup({ updates: fakeUpdates(async () => true) });
  await run();
  assert.equal(log[0], "hold");
  assert.ok(log.includes('check {"force":true}'));
  assert.ok(log.includes("all"));
  assert.equal(log.at(-1), "release");
});

test("the release waits for a slow data refresh, and keeps the shared-only choice on forms", async () => {
  let finish = () => {};
  const slow = new Promise<void>((resolve) => { finish = resolve; });
  const first = setup({ updates: fakeUpdates(async () => true), refreshAll: (l) => slow.then(() => { l.push("all"); }) });
  const done = first.run();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(!first.log.includes("release"), "still held while data loads");
  finish();
  await done;
  assert.equal(first.log.at(-1), "release");

  const form = setup({ hash: "#/mine/new", updates: fakeUpdates(async () => false) });
  await form.run();
  assert.deepEqual(form.log.filter((line) => line === "all" || line === "shared"), ["shared"]);
});

test("a failing update check never shows the error toast, and the hold is still released", async () => {
  const { log, run } = setup({ updates: fakeUpdates(async () => { throw new Error("offline"); }) });
  await run();
  assert.ok(!log.includes("error"));
  assert.ok(log.includes("all"));
  assert.equal(log.at(-1), "release");
});

test("a failing data refresh still shows the error toast", async () => {
  const { log, run } = setup({ updates: fakeUpdates(async () => false), refreshAll: async () => { throw new Error("x"); } });
  await run();
  assert.ok(log.includes("error"));
  assert.equal(log.at(-1), "release");
});
