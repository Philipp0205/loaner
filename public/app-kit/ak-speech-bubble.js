/*
 * AppKit.speechBubble: a floating speech bubble beside any element (made for the mascot). One bubble at a
 * time, placed absolutely inside the anchor's offsetParent, so that parent needs a position other than static.
 * Plain DOM, no dependencies. The app passes every word.
 *
 *   var b = AppKit.speechBubble.show(mascotButton, { text, onTap, hideAfterMs: 6000, label });
 *   b.hide();                      // or AppKit.speechBubble.hide()
 *
 * AppKit.speechBubble.pure holds the "at most N automatic shows per local day" helpers without DOM:
 * localDay, readShown, canShowToday, nextShown. The app keeps the string in localStorage.
 */
(function () {
  'use strict';
  var AppKit = (window.AppKit = window.AppKit || {});

  var HIDE_AFTER_MS = 6000;
  var GAP = 8;
  var current = null;

  // ---------- pure ----------

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /** Local day as YYYY-MM-DD. */
  function localDay(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  /** The saved { day, count } for today. Junk or an old day counts as nothing shown yet. */
  function readShown(raw, now) {
    var day = localDay(now);
    try {
      var saved = JSON.parse(raw);
      var count = Math.floor(Number(saved && saved.count));
      if (saved && saved.day === day && count > 0) return { day: day, count: count };
    } catch (e) { /* bad JSON: start over */ }
    return { day: day, count: 0 };
  }

  /** True while fewer than max automatic shows happened today. */
  function canShowToday(shown, max) {
    return shown.count < max;
  }

  /** The json string to save after one more show. */
  function nextShown(shown) {
    return JSON.stringify({ day: shown.day, count: shown.count + 1 });
  }

  // ---------- show ----------

  /** Removes the bubble on screen, if any, and stops its timer. */
  function hide() {
    var bubble = current;
    if (!bubble) return;
    current = null;
    clearTimeout(bubble.timer);
    bubble.node.remove();
  }

  /** Puts the bubble to the right of the anchor, inside the anchor's offsetParent. */
  function place(node, anchor) {
    var parent = anchor.offsetParent || anchor.parentNode;
    node.style.left = (anchor.offsetLeft + anchor.offsetWidth + GAP) + 'px';
    node.style.top = anchor.offsetTop + 'px';
    parent.appendChild(node);
  }

  /** Builds the div: a polite live region whose text is set as text, never markup. */
  function build(opts) {
    var node = document.createElement('div');
    node.className = 'ak-speech-bubble';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    if (opts.label) node.setAttribute('aria-label', opts.label);
    var button = document.createElement('button');
    button.setAttribute('type', 'button');
    button.className = 'ak-speech-bubble-text';
    button.textContent = opts.text;
    node.appendChild(button);
    return { node: node, button: button };
  }

  /** Shows one bubble beside the anchor, replacing any other. Returns { hide }. */
  function show(anchor, opts) {
    opts = opts || {};
    hide();
    var built = build(opts);
    var bubble = { node: built.node, timer: 0 };
    built.button.addEventListener('click', function () {
      if (opts.onTap) opts.onTap();
      if (current === bubble) hide();
    });
    place(bubble.node, anchor);
    current = bubble;
    bubble.timer = setTimeout(function () {
      if (current === bubble) hide();
    }, typeof opts.hideAfterMs === 'number' ? opts.hideAfterMs : HIDE_AFTER_MS);
    return { hide: function () { if (current === bubble) hide(); } };
  }

  AppKit.speechBubble = {
    show: show,
    hide: hide,
    pure: { localDay: localDay, readShown: readShown, canShowToday: canShowToday, nextShown: nextShown },
  };
})();
