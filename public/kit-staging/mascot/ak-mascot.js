/*
 * AppKit.mascot: a round mascot button with a face that blinks, follows a finger, wobbles on tap and can be
 * petted, plus a speech bubble that says one thing at a time. Plain DOM, no dependencies, no imports from the
 * app: the art (an SVG string) and every string come in through the options.
 *
 *   var m = AppKit.mascot.mount(button, { art: svgString, mood: 'happy', reducedMotion: false });
 *   m.setMood('excited');                       // happy, excited, sleepy or sad
 *   m.say({ text, more, onTap, onDismiss, dismissLabel });  // more is a ready string like "+2 more"
 *   m.say(null);                                // hide the bubble
 *   m.destroy();
 *
 * The art needs these layer classes (each layer also has the class ak-m): ak-m-eyes-open (with an inner
 * ak-m-pupils group that follows the finger), ak-m-eyes-closed, ak-m-eyes-big, ak-m-brows-sad, ak-m-tear,
 * ak-m-mouth-smile, ak-m-mouth-wide, ak-m-mouth-sad. The bubble is placed right after the button and the row
 * gets the class ak-mascot-talking while it shows, so the app can hide its hint.
 *
 * AppKit.mascot.pure holds the logic without DOM: isNight, moodFor, faceFor, pickBubble, readDismissed, addDismissed.
 */
(function () {
  'use strict';
  var AppKit = (window.AppKit = window.AppKit || {});

  var NIGHT_FROM = 22;
  var NIGHT_TO = 7;
  var MAX_DISMISSED = 200;
  var LONG_PRESS_MS = 600;

  // ---------- pure ----------

  /** True from 22:00 to 6:59 local. Takes an hour 0 to 23. */
  function isNight(hour) {
    return hour >= NIGHT_FROM || hour < NIGHT_TO;
  }

  /** The mood to show: excited while a bubble shows, else sleepy at night, else happy. */
  function moodFor(opts) {
    if (opts.bubble) return 'excited';
    return isNight(opts.hour) ? 'sleepy' : 'happy';
  }

  /** Which face layers a mood shows. A blink swaps open or big eyes for closed ones. */
  function faceFor(mood, blinking) {
    var face = { eyes: 'open', mouth: 'smile', brows: false, tear: false };
    if (mood === 'excited') face = { eyes: 'big', mouth: 'wide', brows: false, tear: false };
    if (mood === 'sleepy') face = { eyes: 'closed', mouth: 'smile', brows: false, tear: false };
    if (mood === 'sad') face = { eyes: 'open', mouth: 'sad', brows: true, tear: true };
    if (blinking && face.eyes !== 'closed') face.eyes = 'closed';
    return face;
  }

  /**
   * Which entry to say from an ordered list of { id, ... }. Dismissed ids are skipped. Returns
   * { entry, more } where more counts the other entries still showing, or null when nothing is left.
   */
  function pickBubble(entries, dismissed) {
    var skip = dismissed || [];
    var open = (entries || []).filter(function (e) { return skip.indexOf(e.id) === -1; });
    if (!open.length) return null;
    return { entry: open[0], more: open.length - 1 };
  }

  /** The dismissed ids saved under key, or an empty list when storage is missing or holds junk. */
  function readDismissed(storage, key) {
    try {
      var list = JSON.parse(storage.getItem(key) || '[]');
      return Array.isArray(list) ? list.filter(function (x) { return typeof x === 'string'; }) : [];
    } catch (e) {
      return [];
    }
  }

  /** Adds an id to the saved list (newest last, capped) and returns the new list. */
  function addDismissed(storage, key, id) {
    var list = readDismissed(storage, key).filter(function (x) { return x !== id; });
    list.push(id);
    list = list.slice(-MAX_DISMISSED);
    try { storage.setItem(key, JSON.stringify(list)); } catch (e) { /* full or blocked: it shows again */ }
    return list;
  }

  // ---------- mount ----------

  function el(tag, cls, attrs) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  /** Turns a button into the mascot. Returns { setMood, say, destroy }. */
  function mount(button, opts) {
    opts = opts || {};
    var reduced = typeof opts.reducedMotion === 'boolean'
      ? opts.reducedMotion
      : !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var mood = opts.mood || 'happy';
    var blinking = false;
    var timers = [];
    var down = false;
    var petted = false;
    var pressTimer = null;

    button.classList.add('ak-mascot');
    if (reduced) button.classList.add('ak-mascot-still');
    button.innerHTML = opts.art || '';

    /** Writes the current face onto the button as data attributes the css reads. */
    function paint() {
      var face = faceFor(mood, blinking);
      button.setAttribute('data-mood', mood);
      button.setAttribute('data-eyes', face.eyes);
      button.setAttribute('data-mouth', face.mouth);
      button.setAttribute('data-brows', face.brows ? '1' : '0');
      button.setAttribute('data-tear', face.tear ? '1' : '0');
    }

    /** Runs fn later and remembers the timer so destroy can stop it. */
    function later(fn, ms) {
      var id = setTimeout(fn, ms);
      timers.push(id);
      return id;
    }

    /** Adds a css class for a moment, to play a one-shot animation. */
    function flash(cls, ms) {
      button.classList.add(cls);
      later(function () { button.classList.remove(cls); }, ms);
    }

    /** One blink every few seconds, never in reduced motion. */
    function scheduleBlink() {
      if (reduced) return;
      later(function () {
        blinking = true;
        paint();
        later(function () { blinking = false; paint(); scheduleBlink(); }, 140);
      }, 3000 + Math.random() * 3000);
    }

    /** Moves the pupils toward the finger while it is down, a few units at most. */
    function look(event) {
      if (reduced || !down) return;
      var r = button.getBoundingClientRect();
      var dx = (event.clientX - (r.left + r.width / 2)) / r.width;
      var dy = (event.clientY - (r.top + r.height / 2)) / r.height;
      button.style.setProperty('--ak-ex', Math.max(-3, Math.min(3, dx * 8)).toFixed(1));
      button.style.setProperty('--ak-ey', Math.max(-3, Math.min(3, dy * 8)).toFixed(1));
    }

    function onDown(event) {
      down = true;
      petted = false;
      look(event);
      clearTimeout(pressTimer);
      pressTimer = setTimeout(function () {
        petted = true;
        if (!reduced) flash('ak-mascot-pet', 900);
      }, LONG_PRESS_MS);
    }

    function onUp() {
      down = false;
      clearTimeout(pressTimer);
      button.style.setProperty('--ak-ex', '0');
      button.style.setProperty('--ak-ey', '0');
    }

    /** Runs before the app's own click handler: a pet swallows the tap, a real tap wobbles. */
    function onClick(event) {
      if (petted) {
        petted = false;
        event.stopImmediatePropagation();
        event.preventDefault();
        return;
      }
      if (!reduced) flash('ak-mascot-wobble', 520);
    }

    function onMenu(event) { event.preventDefault(); }

    button.addEventListener('pointerdown', onDown);
    button.addEventListener('pointermove', look);
    button.addEventListener('pointerup', onUp);
    button.addEventListener('pointercancel', onUp);
    button.addEventListener('pointerleave', onUp);
    button.addEventListener('click', onClick, true);
    button.addEventListener('contextmenu', onMenu);

    // The bubble lives right after the button. It is a polite live region, so a new line is read out.
    var bubble = el('div', 'ak-mascot-bubble', { 'aria-live': 'polite', hidden: '' });
    button.after(bubble);

    function say(spec) {
      var row = button.parentElement;
      bubble.replaceChildren();
      if (!spec) {
        bubble.hidden = true;
        if (row) row.classList.remove('ak-mascot-talking');
        return;
      }
      var main = el('button', 'ak-mascot-say', { type: 'button' });
      main.append(el('span', 'ak-mascot-text'));
      main.firstChild.textContent = spec.text;
      if (spec.more) {
        var more = el('span', 'ak-mascot-more');
        more.textContent = spec.more;
        main.append(more);
      }
      main.addEventListener('click', function () { if (spec.onTap) spec.onTap(); });
      var x = el('button', 'ak-mascot-x', { type: 'button', 'aria-label': spec.dismissLabel || 'Hide' });
      x.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>';
      x.addEventListener('click', function () { if (spec.onDismiss) spec.onDismiss(); });
      bubble.append(main, x);
      bubble.hidden = false;
      if (row) row.classList.add('ak-mascot-talking');
    }

    paint();
    scheduleBlink();

    return {
      setMood: function (next) { mood = next; paint(); },
      say: say,
      destroy: function () {
        timers.forEach(clearTimeout);
        clearTimeout(pressTimer);
        button.removeEventListener('pointerdown', onDown);
        button.removeEventListener('pointermove', look);
        button.removeEventListener('pointerup', onUp);
        button.removeEventListener('pointercancel', onUp);
        button.removeEventListener('pointerleave', onUp);
        button.removeEventListener('click', onClick, true);
        button.removeEventListener('contextmenu', onMenu);
        say(null);
        bubble.remove();
      },
    };
  }

  AppKit.mascot = {
    mount: mount,
    pure: { isNight: isNight, moodFor: moodFor, faceFor: faceFor, pickBubble: pickBubble, readDismissed: readDismissed, addDismissed: addDismissed },
  };
})();
