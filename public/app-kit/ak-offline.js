/*
 * AppKit.offline: the generic parts of an offline-first app. A small key-value store on IndexedDB, an online
 * state, and an outbox that keeps writes in order and sends them later. Plain ES5, no dependencies, no
 * imports. It knows nothing about your routes or your data: the app passes in how to send one record.
 *
 *   var store = AppKit.offline.store('my-app', ['responses', 'outbox']);   // or AppKit.offline.memoryStore()
 *   store.put('responses', '/x', { a: 1 }).then(...);   // get(store, key), del(store, key), all(store), clear()
 *
 *   var net = AppKit.offline.net;                       // offline(), markOnline(), markOffline(), on(fn) -> off
 *
 *   var outbox = AppKit.offline.outbox({
 *     store: store,
 *     send: function (record) { return fetch(...).then(r => r.status, () => 0); },  // send record.key as the
 *                                                                                  // Idempotency-Key header
 *     classify: function (status) { return 'done'; },   // optional: 'done' | 'conflict' | 'retry'
 *     onConflict: function (record, status) {},         // optional, the record is dropped
 *     onDrained: function (count) {},                   // optional, the queue became empty after sending
 *   });
 *   outbox.add({ method: 'PUT', path: '/x', body: {} }).then(function (record) { ... });
 *   outbox.start();                                     // drains now, on online, focus, visible, every 20 s
 *
 * store(name, stores): every call resolves to null (or [] for all) when IndexedDB is missing or throws, so
 * the app still works online. Keys are out of line. all(store) gives [{ key, value }] in key order.
 * put resolves true when the value was kept.
 *
 * outbox: add() fills key (an idempotency key), seq (oldest first), at and tries. drain() sends one record
 * at a time in seq order. done removes the record, conflict removes it and calls onConflict, retry stops
 * and tries again later (5 s, 15 s, then 60 s). Two drains never run at once. A drain that is called while
 * net.offline() does nothing. on(fn) calls fn(count) after every add and delete.
 *
 * AppKit.offline.pure holds the logic without DOM: classify, delayFor, nextSeq.
 * AppKit.offline.createNet() makes a separate online state (tests).
 */
(function () {
  'use strict';
  var AppKit = (window.AppKit = window.AppKit || {});
  if (AppKit.offline) return;

  var DEFAULT_DELAYS = [5000, 15000, 60000];
  var DEFAULT_INTERVAL = 20000;

  // ---------- pure ----------

  /** What a send result means: 2xx done, 0 (network), 401, 408, 429 and 5xx retry, any other 4xx conflict. */
  function classify(status) {
    if (status >= 200 && status < 300) return 'done';
    if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) return 'retry';
    if (status >= 400 && status < 500) return 'conflict';
    return 'retry';
  }

  /** The wait before try number `tries` (1 is the first retry). The last delay repeats. */
  function delayFor(tries, delays) {
    var list = delays && delays.length ? delays : DEFAULT_DELAYS;
    return list[Math.max(0, Math.min(tries - 1, list.length - 1))];
  }

  /** The next sequence number: one more than the highest seq in the records, or 1. */
  function nextSeq(records) {
    var max = 0;
    (records || []).forEach(function (r) { if (r && r.seq > max) max = r.seq; });
    return max + 1;
  }

  // ---------- stores ----------

  function compareKeys(a, b) {
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  }

  function copy(value) {
    try { return typeof structuredClone === 'function' ? structuredClone(value) : value; } catch (e) { return value; }
  }

  /** The store API in memory: for tests and for browsers without IndexedDB. */
  function memoryStore() {
    var maps = {};
    function map(name) { return maps[name] || (maps[name] = new Map()); }
    return {
      get: function (name, key) {
        return Promise.resolve(map(name).has(key) ? copy(map(name).get(key)) : null);
      },
      put: function (name, key, value) {
        map(name).set(key, copy(value));
        return Promise.resolve(true);
      },
      del: function (name, key) {
        map(name).delete(key);
        return Promise.resolve(true);
      },
      all: function (name) {
        var rows = [];
        map(name).forEach(function (value, key) { rows.push({ key: key, value: copy(value) }); });
        rows.sort(function (a, b) { return compareKeys(a.key, b.key); });
        return Promise.resolve(rows);
      },
      clear: function () {
        maps = {};
        return Promise.resolve(true);
      },
    };
  }

  /** One IndexedDB database (version 1) with one object store per name. */
  function store(dbName, names) {
    var opening = null;

    function open() {
      if (opening) return opening;
      opening = new Promise(function (resolve) {
        try {
          var request = indexedDB.open(dbName, 1);
          request.onupgradeneeded = function () {
            names.forEach(function (n) { request.result.createObjectStore(n); });
          };
          request.onsuccess = function () { resolve(request.result); };
          request.onerror = function () { resolve(null); };
          request.onblocked = function () { resolve(null); };
        } catch (e) {
          resolve(null);
        }
      });
      return opening;
    }

    /** Runs one request in its own transaction. Resolves to finish(request), or the fallback on any failure. */
    function run(name, mode, fallback, make, finish) {
      return open().then(function (db) {
        if (!db) return fallback;
        return new Promise(function (resolve) {
          try {
            var tx = db.transaction(name, mode);
            var request = make(tx.objectStore(name));
            tx.oncomplete = function () { resolve(finish ? finish(request) : request.result); };
            tx.onerror = function () { resolve(fallback); };
            tx.onabort = function () { resolve(fallback); };
          } catch (e) {
            resolve(fallback);
          }
        });
      });
    }

    function rowsOf(os) {
      var rows = [];
      var request = os.openCursor();
      request.onsuccess = function () {
        var cursor = request.result;
        if (!cursor) return;
        rows.push({ key: cursor.key, value: cursor.value });
        cursor.continue();
      };
      request.rows = rows;
      return request;
    }

    return {
      get: function (name, key) {
        return run(name, 'readonly', null, function (os) { return os.get(key); }).then(function (v) { return v === undefined ? null : v; });
      },
      put: function (name, key, value) {
        return run(name, 'readwrite', null, function (os) { return os.put(value, key); }, function () { return true; });
      },
      del: function (name, key) {
        return run(name, 'readwrite', null, function (os) { return os.delete(key); }, function () { return true; });
      },
      all: function (name) {
        return run(name, 'readonly', [], rowsOf, function (request) { return request.rows; }).then(function (rows) { return rows || []; });
      },
      clear: function () {
        return names.reduce(function (chain, n) {
          return chain.then(function () { return run(n, 'readwrite', null, function (os) { return os.clear(); }, function () { return true; }); });
        }, Promise.resolve());
      },
    };
  }

  // ---------- net ----------

  /** An online state. Offline when the browser says so, or after markOffline() until markOnline(). */
  function createNet() {
    var failed = false;
    var last = false;
    var listeners = [];

    function browserOffline() {
      return typeof navigator !== 'undefined' && navigator.onLine === false;
    }
    function offline() { return browserOffline() || failed; }
    function announce() {
      var now = offline();
      if (now === last) return;
      last = now;
      listeners.slice().forEach(function (fn) { fn(now); });
    }

    last = offline();
    if (typeof window.addEventListener === 'function') {
      // "online" clears the flag so the next call is tried for real.
      window.addEventListener('online', function () { failed = false; announce(); });
      window.addEventListener('offline', announce);
    }

    return {
      offline: offline,
      browserOffline: browserOffline,
      markOnline: function () { failed = false; announce(); },
      markOffline: function () { failed = true; announce(); },
      on: function (fn) {
        listeners.push(fn);
        return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
      },
    };
  }

  // ---------- outbox ----------

  /** A queue of writes kept in the store until send() accepts them. See the header for the options. */
  function outbox(opts) {
    var db = opts.store;
    var name = opts.name || 'outbox';
    var net = opts.net || AppKit.offline.net;
    var classifier = opts.classify || classify;
    var delays = opts.delays || DEFAULT_DELAYS;
    var listeners = [];
    var adding = Promise.resolve();
    var running = null;
    var timer = null;
    var interval = null;
    var started = false;
    var handlers = [];

    function list() {
      return db.all(name).then(function (rows) {
        return rows.map(function (row) { return row.value; }).sort(function (a, b) { return a.seq - b.seq; });
      });
    }
    function count() { return list().then(function (records) { return records.length; }); }

    /** Tells the listeners how many records wait now. */
    function notify() {
      return count().then(function (n) { listeners.slice().forEach(function (fn) { fn(n); }); return n; });
    }

    function newKey() {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
      return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
    }

    /** Queues a record at the end. Adds run one after the other so two seq numbers never clash. */
    function add(record) {
      var made = adding.then(function () {
        return list().then(function (records) {
          var rec = Object.assign({}, record);
          rec.seq = nextSeq(records);
          rec.key = rec.key || newKey();
          rec.at = rec.at || Date.now();
          rec.tries = 0;
          return db.put(name, rec.seq, rec).then(function (kept) {
            if (!kept) throw new Error('Could not save on this device');
            return notify().then(function () { return rec; });
          });
        });
      });
      adding = made.then(null, function () {});
      return made;
    }

    function sendSafe(record) {
      return new Promise(function (resolve) { resolve(opts.send(record)); }).then(function (s) { return s || 0; }, function () { return 0; });
    }

    /** Waits, then tries again. The timer is not gated by net.offline(), so a failed try can be retried. */
    function retryLater(tries) {
      clearTimeout(timer);
      timer = setTimeout(function () { attempt(); }, delayFor(tries, delays));
    }

    /** Handles one result. Resolves true to go on with the next record. */
    function settle(record, status, result) {
      var verdict = classifier(status);
      if (verdict === 'retry') {
        var again = Object.assign({}, record, { tries: record.tries + 1 });
        return db.put(name, record.seq, again).then(function () {
          retryLater(again.tries);
          return false;
        });
      }
      return db.del(name, record.seq).then(function () {
        if (verdict === 'conflict') {
          result.conflicts++;
          if (opts.onConflict) opts.onConflict(record, status);
        } else {
          result.sent++;
        }
        return notify().then(function () { return true; });
      });
    }

    function step(records, i, result) {
      if (i >= records.length) return Promise.resolve();
      return sendSafe(records[i]).then(function (status) {
        return settle(records[i], status, result);
      }).then(function (go) {
        return go ? step(records, i + 1, result) : undefined;
      });
    }

    function run() {
      var result = { sent: 0, conflicts: 0, left: 0 };
      return list().then(function (records) {
        return step(records, 0, result);
      }).then(count).then(function (left) {
        result.left = left;
        var done = result.sent + result.conflicts;
        if (left === 0 && done > 0 && opts.onDrained) opts.onDrained(done);
        return result;
      });
    }

    /** Sends the queue. Without force, does nothing while net.offline(). */
    function go(force) {
      if (running) return running;
      if (force ? net.browserOffline() : net.offline()) {
        return count().then(function (n) { return { sent: 0, conflicts: 0, left: n }; });
      }
      var mine = run().then(function (r) { running = null; return r; }, function (e) { running = null; throw e; });
      running = mine;
      return mine;
    }

    /** A background try: the failed flag does not block it, only the browser saying there is no network. */
    function attempt() { return go(true).then(null, function () {}); }

    function listen(target, type, fn) {
      target.addEventListener(type, fn);
      handlers.push(function () { target.removeEventListener(type, fn); });
    }

    function start() {
      if (started) return;
      started = true;
      listen(window, 'online', attempt);
      listen(window, 'focus', attempt);
      listen(document, 'visibilitychange', function () { if (!document.hidden) attempt(); });
      interval = setInterval(attempt, opts.intervalMs || DEFAULT_INTERVAL);
      // Coming back online (a request got through after a failure) drains at once.
      handlers.push(net.on(function (off) { if (!off) attempt(); }));
      attempt();
    }

    function stop() {
      started = false;
      handlers.forEach(function (off) { off(); });
      handlers = [];
      clearInterval(interval);
      clearTimeout(timer);
    }

    return {
      add: add,
      list: list,
      count: count,
      drain: function () { return go(false); },
      start: start,
      stop: stop,
      on: function (fn) {
        listeners.push(fn);
        return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
      },
    };
  }

  AppKit.offline = {
    store: store,
    memoryStore: memoryStore,
    createNet: createNet,
    net: createNet(),
    outbox: outbox,
    pure: { classify: classify, delayFor: delayFor, nextSeq: nextSeq },
  };
})();
