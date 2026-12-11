/*
 * AppKit.offlineStatus: a small calm pill that shows the offline state and how many changes wait to sync.
 * Plain DOM, no dependencies. Pair it with AppKit.offline (it only needs an outbox and a net).
 *
 *   var status = AppKit.offlineStatus.mount({
 *     outbox: outbox, net: AppKit.offline.net,
 *     parent: document.body,            // optional
 *     copy: { offline: 'Offline' },     // optional: overrides any of the strings below
 *     syncedMs: 2500,                   // optional: how long "synced" stays
 *   });
 *   status.destroy();
 *
 * The pill is role="status" (a polite live region) with class ak-offline-pill, data-offline-pill and
 * data-pending-count. It shows copy.offline while offline, copy.pending(n) while n > 0 (both are joined
 * with copy.join), and copy.synced for syncedMs after the queue drains. Otherwise it is hidden.
 *
 * AppKit.offlineStatus.pure.textFor(state, copy) is the logic without DOM.
 */
(function () {
  'use strict';
  var AppKit = (window.AppKit = window.AppKit || {});

  var COPY = {
    offline: 'Offline',
    pending: function (n) { return n === 1 ? '1 change waiting to sync' : n + ' changes waiting to sync'; },
    synced: 'All changes synced',
    join: ' \u00b7 ',
  };

  /** The defaults with the app's overrides on top. */
  function withCopy(over) {
    var out = {};
    Object.keys(COPY).forEach(function (k) { out[k] = COPY[k]; });
    Object.keys(over || {}).forEach(function (k) { out[k] = over[k]; });
    return out;
  }

  /** The text for { offline, count, synced }, or '' when the pill should be hidden. */
  function textFor(state, copy) {
    var parts = [];
    if (state.offline) parts.push(copy.offline);
    if (state.count > 0) parts.push(copy.pending(state.count));
    if (parts.length) return parts.join(copy.join);
    return state.synced ? copy.synced : '';
  }

  /** Puts the pill on the page and keeps it up to date. Returns { destroy }. */
  function mount(opts) {
    var copy = withCopy(opts.copy);
    var state = { offline: !!opts.net.offline(), count: 0, synced: false };
    var syncedTimer = null;
    var pill = document.createElement('div');
    pill.className = 'ak-offline-pill';
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    pill.setAttribute('data-offline-pill', '');

    /** Writes the state onto the pill. */
    function paint() {
      var text = textFor(state, copy);
      pill.hidden = !text;
      pill.textContent = text;
      pill.setAttribute('data-pending-count', String(state.count));
      pill.setAttribute('data-state', state.offline ? 'offline' : state.synced ? 'synced' : state.count ? 'pending' : 'idle');
    }

    /** The queue emptied: say so for a moment. */
    function flashSynced() {
      state.synced = true;
      clearTimeout(syncedTimer);
      syncedTimer = setTimeout(function () { state.synced = false; paint(); }, opts.syncedMs || 2500);
    }

    function onCount(n) {
      var drained = state.count > 0 && n === 0;
      state.count = n;
      if (drained) flashSynced();
      else if (n > 0) state.synced = false;
      paint();
    }

    var offNet = opts.net.on(function (off) { state.offline = !!off; paint(); });
    var offBox = opts.outbox.on(onCount);
    paint();
    (opts.parent || document.body).appendChild(pill);
    opts.outbox.count().then(function (n) { if (n !== state.count) { state.count = n; paint(); } });

    return {
      destroy: function () {
        clearTimeout(syncedTimer);
        offNet();
        offBox();
        pill.remove();
      },
    };
  }

  AppKit.offlineStatus = { mount: mount, pure: { textFor: textFor }, COPY: COPY };
})();
