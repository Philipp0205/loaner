/*
 * AppKit.chatRoom: a group chat. Message rows with a coloured bar and name, reactions, replies, edit
 * and delete. Plain DOM, no dependencies, no imports from
 * the app: everything the app owns (routes, strings, login) comes in through the options.
 *
 *   var room = AppKit.chatRoom.mount(el, {
 *     meId: user.id,
 *     load: function () { return get('/chat'); },                 // { messages: [...] } or an array, oldest first
 *     send: function (text, extra) { return post('/chat', ...); }, // extra is { replyTo: id } for a reply; resolves the saved message
 *     react: function (id, emoji, on) { ... },                    // resolves { reactions: [{ emoji, count, mine }] }
 *     edit: function (id, text) { ... },                          // resolves the saved message
 *     remove: function (id) { ... },                              // resolves when deleted
 *     markRead: function () { ... },                              // optional
 *     poll: true, pollMs: 3000,                                   // poll: false turns polling off
 *     members: [{ id, name }, ...],                               // optional, or a function returning it: unique colours and @ mentions
 *     copy: { send: 'Send', ... }                                 // optional strings, English defaults below
 *   });
 *   room.refresh(); room.destroy();
 *
 * A message from load is { id, userId, userName, body, createdAt, reactions?, replyTo?, editedAt?, deleted? }.
 * reactions is [{ emoji, count, mine }], replyTo is { id, name, snippet, deleted }. Text always goes in with
 * textContent (links through AppKit.chatLinks when it is loaded, http and https only).
 *
 * Touch: hold a message (about 500 ms) for the reaction bar, swipe right (about 60 px) to reply.
 * Desktop: a small react button on hover or focus. Enter sends, Shift+Enter breaks the line; on touch
 * Enter breaks the line. AppKit.chatRoom.pure holds the logic that needs no DOM (tests use it).
 *
 * Needs ak-chat-room.css. Plain ES5. The only global it adds is window.AppKit.
 */
(function () {
  'use strict';

  var AppKit = window.AppKit = window.AppKit || {};
  if (AppKit.chatRoom) {
    return;
  }

  var REACTIONS = ['\uD83D\uDC4D', '\u2764\uFE0F', '\uD83D\uDE02', '\uD83D\uDE2E', '\uD83D\uDE22', '\uD83D\uDD25', '\uD83D\uDE0D'];
  // Twelve hues that read on both black and white (WCAG AA).
  var COLORS = ['#dd341a', '#b26017', '#857532', '#6d7c34', '#3c852e', '#2e8559', '#31817b', '#267da8', '#466de5', '#7d66c5', '#ad47cf', '#de158a'];
  var LONG_PRESS_MS = 500;
  var MOVE_CANCEL_PX = 8;
  var SWIPE_REPLY_PX = 60;
  var SWIPE_MAX_PX = 80;
  var GROUP_GAP_MS = 5 * 60 * 1000;
  var FLASH_MS = 1600;
  var DEFAULT_POLL_MS = 3000;
  var DEFAULT_MAX = 1000;
  var NEAR_BOTTOM_PX = 80;
  var INPUT_MAX_PX = 136;
  var SNIPPET_MAX = 120;
  var MENTION_QUERY_MAX = 30;
  var MENTION_LIMIT = 6;
  var DEFAULT_COPY = {
    mentionsLabel: 'Mention a member',
    send: 'Send', sending: 'Sending\u2026', failed: 'Not sent. Tap to retry.', empty: 'No messages yet.',
    placeholder: 'Message', you: 'You', edited: 'edited', deleted: 'Message deleted',
    react: 'React', reply: 'Reply', copy: 'Copy', copied: 'Copied', edit: 'Edit', del: 'Delete',
    save: 'Save', cancel: 'Cancel', editLabel: 'Edit message', cancelReply: 'Cancel reply',
    deleteConfirm: 'Delete this message? It is removed for everyone in the chat.',
    quoteGone: 'Original message deleted', today: 'Today', yesterday: 'Yesterday',
    reactFailed: 'Could not save that reaction.', editFailed: 'Could not save that edit.', deleteFailed: 'Could not delete that message.'
  };

  // ---------- pure helpers (no DOM) ----------

  /**
   * A colour for an id. With an ordered list of member ids, a member gets COLORS[index % 12] (unique for the
   * first twelve). An id that is not in the list, or no list, gets a stable hash colour.
   */
  function colorFor(id, ids) {
    var text = String(id === null || id === undefined ? '' : id);
    var at = Array.isArray(ids) ? ids.indexOf(text) : -1;
    if (at >= 0) {
      return COLORS[at % COLORS.length];
    }
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return COLORS[(hash >>> 0) % COLORS.length];
  }

  /** YYYY-MM-DD of a time in the phone's own time zone. */
  function dayKey(ms) {
    var d = new Date(ms);
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  /** The text of a day line: Today, Yesterday, or a short date. */
  function dayLabel(ms, now, copy) {
    var words = copy || DEFAULT_COPY;
    if (dayKey(ms) === dayKey(now)) {
      return words.today;
    }
    var before = new Date(now);
    before.setDate(before.getDate() - 1);
    if (dayKey(ms) === dayKey(before.getTime())) {
      return words.yesterday;
    }
    try {
      return new Date(ms).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
    } catch (e) {
      return dayKey(ms);
    }
  }

  /** True when a message starts a new day, so a day line goes above it. The first message always does. */
  function needsDayLine(previous, message) {
    if (typeof message.createdAt !== 'number') {
      return false;
    }
    return !previous || typeof previous.createdAt !== 'number' || dayKey(previous.createdAt) !== dayKey(message.createdAt);
  }

  /** True when a message follows one from the same person on the same day within five minutes. It sits closer to it. */
  function isGrouped(previous, message) {
    if (!previous || previous.userId !== message.userId || needsDayLine(previous, message)) {
      return false;
    }
    return typeof previous.createdAt === 'number' && typeof message.createdAt === 'number' && message.createdAt - previous.createdAt <= GROUP_GAP_MS;
  }

  function rank(emoji) {
    var at = REACTIONS.indexOf(emoji);
    return at < 0 ? REACTIONS.length : at;
  }

  /** The reactions after I tap one emoji: mine flips and the count follows. Quick order first. Returns a new list. */
  function toggleReaction(list, emoji) {
    var next = [];
    var found = false;
    var i;
    for (i = 0; i < (list || []).length; i++) {
      var item = { emoji: list[i].emoji, count: list[i].count, mine: !!list[i].mine };
      if (item.emoji === emoji) {
        found = true;
        item.mine = !item.mine;
        item.count += item.mine ? 1 : -1;
      }
      if (item.count > 0) {
        next.push(item);
      }
    }
    if (!found) {
      next.push({ emoji: emoji, count: 1, mine: true });
    }
    return next.map(function (item, at) { return { item: item, at: at }; })
      .sort(function (a, b) { return rank(a.item.emoji) - rank(b.item.emoji) || a.at - b.at; })
      .map(function (entry) { return entry.item; });
  }

  /** One line of a message for a reply preview: whitespace collapsed, cut with three dots. */
  function snippet(text, max) {
    var limit = max || SNIPPET_MAX;
    var line = String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').replace(/^ | $/g, '');
    return line.length > limit ? line.slice(0, limit - 3).replace(/ $/, '') + '...' : line;
  }

  /** True when a drag is a reply swipe: far enough to the right and mostly sideways. */
  function swipeReady(dx, dy) {
    return dx >= SWIPE_REPLY_PX && Math.abs(dy) <= dx / 2;
  }

  /** True when a finger moved far enough to cancel a long press. */
  function movedTooFar(dx, dy) {
    return Math.sqrt(dx * dx + dy * dy) > MOVE_CANCEL_PX;
  }

  /** True when a keydown Enter should send: not Shift, not while composing, and not on a touch screen. */
  function enterSends(event, touchUi) {
    return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && !touchUi;
  }

  function codePoints(text) {
    return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '_').length;
  }

  function trim(text) {
    return String(text === null || text === undefined ? '' : text).replace(/^\s+|\s+$/g, '');
  }

  // ---------- mentions (no DOM) ----------

  /** True for a letter, a digit or an underscore. Used the same way on the server (server/chat-room.ts). */
  function isWordChar(ch) {
    return !!ch && (/[0-9_]/.test(ch) || ch.toLowerCase() !== ch.toUpperCase());
  }

  /** The name at `at` after an @: longest first, case-insensitive, not followed by a word character. */
  function nameAt(text, at, sorted) {
    for (var i = 0; i < sorted.length; i++) {
      var end = at + sorted[i].length;
      if (text.slice(at, end).toLowerCase() === sorted[i].toLowerCase() && !isWordChar(text.charAt(end))) {
        return sorted[i];
      }
    }
    return null;
  }

  function longestFirst(names) {
    var seen = {};
    var out = [];
    for (var i = 0; i < names.length; i++) {
      if (typeof names[i] === 'string' && names[i] !== '' && !seen[names[i]]) {
        seen[names[i]] = true;
        out.push(names[i]);
      }
    }
    return out.sort(function (a, b) { return b.length - a.length; });
  }

  /**
   * The @Names of `names` in a text, as { start, end, name }. An @ counts at the start or after a non-word
   * character, so an email address is not a mention. Longest name wins, case is ignored, a name ends at a
   * non-word character. Hits are in text order and do not overlap.
   */
  function findMentions(text, names) {
    var source = String(text === null || text === undefined ? '' : text);
    var sorted = longestFirst(names || []);
    var hits = [];
    var i = 0;
    while (i < source.length) {
      var name = source.charAt(i) === '@' && !isWordChar(source.charAt(i - 1)) ? nameAt(source, i + 1, sorted) : null;
      if (name === null) {
        i += 1;
      } else {
        hits.push({ start: i, end: i + 1 + name.length, name: name });
        i += 1 + name.length;
      }
    }
    return hits;
  }

  /** The mention being typed at the caret: { start, query } or null. The @ is at the start or after a non-word character. */
  function mentionAt(text, caret) {
    var source = String(text === null || text === undefined ? '' : text);
    for (var i = caret - 1; i >= 0 && caret - i <= MENTION_QUERY_MAX; i--) {
      var ch = source.charAt(i);
      if (ch === '\n' || ch === '\r') {
        return null;
      }
      if (ch === '@') {
        var query = source.slice(i + 1, caret);
        return !isWordChar(source.charAt(i - 1)) && !/^\s/.test(query) ? { start: i, query: query } : null;
      }
    }
    return null;
  }

  /** Members to offer for a query, never me: names that start with it first, then names with a word that does. */
  function mentionMatches(people, query, selfId, limit) {
    var q = String(query || '').toLowerCase();
    var first = [];
    var later = [];
    for (var i = 0; i < (people || []).length; i++) {
      var name = String(people[i].name).toLowerCase();
      if (people[i].id === selfId) {
        continue;
      }
      if (name.indexOf(q) === 0) {
        first.push(people[i]);
      } else if (name.indexOf(' ' + q) >= 0) {
        later.push(people[i]);
      }
    }
    return first.concat(later).slice(0, limit || MENTION_LIMIT);
  }

  /** Replaces the typed "@query" (start to caret) with "@Name " and says where the caret goes: { text, caret }. */
  function insertMention(text, start, caret, name) {
    var source = String(text);
    var add = '@' + name + ' ';
    return { text: source.slice(0, start) + add + source.slice(caret), caret: start + add.length };
  }

  var pure = {
    REACTIONS: REACTIONS, COLORS: COLORS, colorFor: colorFor, dayKey: dayKey, dayLabel: dayLabel, needsDayLine: needsDayLine,
    isGrouped: isGrouped, toggleReaction: toggleReaction, snippet: snippet, swipeReady: swipeReady,
    movedTooFar: movedTooFar, enterSends: enterSends, findMentions: findMentions, mentionAt: mentionAt,
    mentionMatches: mentionMatches, insertMention: insertMention
  };

  // ---------- small DOM helpers ----------

  function isHidden() {
    return !!document.hidden;
  }

  function touchUi() {
    return !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
  }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text) {
      node.textContent = text;
    }
    return node;
  }

  function button(className, text, label) {
    var node = element('button', className, text);
    node.setAttribute('type', 'button');
    if (label) {
      node.setAttribute('aria-label', label);
    }
    return node;
  }

  function defaultTime(ms) {
    try {
      return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function toast(text, kind) {
    if (AppKit.toast) {
      AppKit.toast(text, kind ? { kind: kind } : undefined);
    }
  }

  /** Puts text on the clipboard, with a textarea fallback for pages where the async API is missing. */
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = element('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      var done = false;
      try {
        done = document.execCommand('copy');
      } catch (e) {
        done = false;
      }
      document.body.removeChild(area);
      if (done) {
        resolve();
      } else {
        reject(new Error('copy failed'));
      }
    });
  }

  // ---------- poll ----------

  /** Calls fn every ms, never twice at once, paused while the page is hidden, at once when it is visible again. */
  function poller(fn, ms) {
    var on = false;
    var busy = false;
    var generation = 0;

    function arm() {
      var mine = generation;
      setTimeout(function () {
        if (on && mine === generation && !isHidden()) {
          run();
        }
      }, ms);
    }

    function run() {
      if (busy) {
        return;
      }
      busy = true;
      var result;
      try {
        result = fn();
      } catch (e) {
        result = null;
      }
      var done = function () {
        busy = false;
        if (on && !isHidden()) {
          arm();
        }
      };
      Promise.resolve(result).then(done, done);
    }

    function onVisibility() {
      if (!on) {
        return;
      }
      generation += 1;
      if (!isHidden()) {
        run();
      }
    }

    return {
      start: function () {
        if (!on) {
          on = true;
          document.addEventListener('visibilitychange', onVisibility);
          if (!isHidden() && !busy) {
            arm();
          }
        }
      },
      stop: function () {
        if (on) {
          on = false;
          generation += 1;
          document.removeEventListener('visibilitychange', onVisibility);
        }
      }
    };
  }

  // ---------- mount ----------

  function mount(host, opts) {
    if (!host || typeof host.appendChild !== 'function') {
      throw new TypeError('AppKit.chatRoom.mount: an element is required');
    }
    if (!opts || typeof opts.meId !== 'string' || opts.meId === '') {
      throw new TypeError('AppKit.chatRoom.mount: meId is required');
    }
    if (typeof opts.load !== 'function' || typeof opts.send !== 'function') {
      throw new TypeError('AppKit.chatRoom.mount: load and send are required');
    }

    var meId = opts.meId;
    var maxLength = typeof opts.maxLength === 'number' && opts.maxLength > 0 ? opts.maxLength : DEFAULT_MAX;
    var formatTime = typeof opts.formatTime === 'function' ? opts.formatTime : defaultTime;
    var copy = {};
    var key;
    for (key in DEFAULT_COPY) {
      copy[key] = opts.copy && typeof opts.copy[key] === 'string' ? opts.copy[key] : DEFAULT_COPY[key];
    }

    var server = [];     // what load() last returned
    var confirmed = [];  // saved by send(), not in the polled data yet
    var local = [];      // pending and failed messages of this device
    var serverIds = {};
    var needsRead = false;
    var firstLoad = true;
    var loadId = 0;
    var localSeq = 0;
    var chain = Promise.resolve();
    var lastSignature = null;
    var destroyed = false;
    var barFor = null;      // id of the message whose reaction bar is open
    var barByKey = false;   // opened by the button, so focus moves into the bar
    var editing = null;     // { id, text, fresh, busy }
    var replyTo = null;     // { id, name, snippet, color, mine }
    var flashTimer = 0;
    var pressTimer = 0;
    var press = null;       // { x, y, id } while a finger may become a long press
    var pressFired = false;   // a long press opened the bar and the finger is still down
    var pressGuard = 0;
    var suppressUntil = 0;    // clicks until then belong to the lift of a long press or a swipe
    var swipe = null;       // { id, x, y, dx, on, row }
    var ignoreScrollUntil = 0;

    // DOM
    var root = element('div', 'ak-room');
    var list = element('div', 'ak-room-log');
    list.setAttribute('role', 'log');
    list.setAttribute('aria-live', 'polite');
    var form = element('form', 'ak-room-compose');
    var replyBox = element('div', 'ak-room-reply-slot');
    var picker = element('div', 'ak-room-mentions');
    picker.setAttribute('role', 'listbox');
    picker.setAttribute('aria-label', copy.mentionsLabel);
    picker.setAttribute('hidden', '');
    var mention = null;     // { start, items, active } while the picker is open
    var input = element('textarea', 'ak-room-input');
    input.setAttribute('rows', '1');
    input.setAttribute('placeholder', copy.placeholder);
    input.setAttribute('aria-label', copy.placeholder);
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('enterkeyhint', 'send');
    var sendButton = element('button', 'ak-room-send', copy.send);
    sendButton.setAttribute('type', 'submit');
    sendButton.disabled = true;
    form.appendChild(picker);
    form.appendChild(replyBox);
    form.appendChild(input);
    form.appendChild(sendButton);
    root.appendChild(list);
    root.appendChild(form);
    host.appendChild(root);

    // ---------- members and colours ----------

    /** The members now: an array, or what the function returns, cleaned to { id, name }. Read on every use. */
    function members() {
      var raw = typeof opts.members === 'function' ? opts.members() : opts.members;
      var out = [];
      for (var i = 0; Array.isArray(raw) && i < raw.length; i++) {
        if (raw[i] && typeof raw[i].id === 'string' && typeof raw[i].name === 'string' && raw[i].name !== '') {
          out.push({ id: raw[i].id, name: raw[i].name });
        }
      }
      return out;
    }

    function memberIds() {
      return members().map(function (member) { return member.id; });
    }

    /** The colour of one person: their place in the member list, else the hash. */
    function colorOf(id) {
      return colorFor(id, memberIds());
    }

    function nearBottom() {
      return list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_BOTTOM_PX;
    }

    // When the keyboard opens the pane gets shorter. Keep the newest message in view if it was at the bottom.
    var pinned = true;
    function onScroll() {
      pinned = nearBottom();
      if (barFor && Date.now() > ignoreScrollUntil) {
        closeBar();
      }
    }
    function onResize() {
      if (pinned) {
        list.scrollTop = list.scrollHeight;
      }
    }
    var viewport = window.visualViewport;
    list.addEventListener('scroll', onScroll);
    window.addEventListener('resize', onResize);
    if (viewport && viewport.addEventListener) {
      viewport.addEventListener('resize', onResize);
    }

    function items() {
      return server.concat(confirmed, local);
    }

    function find(id) {
      var all = items();
      for (var i = 0; i < all.length; i++) {
        if (all[i].id === id) {
          return all[i];
        }
      }
      return null;
    }

    function reactionKey(message) {
      var out = [];
      var list2 = message.reactions || [];
      for (var i = 0; i < list2.length; i++) {
        out.push(list2[i].emoji + list2[i].count + (list2[i].mine ? 'm' : ''));
      }
      return out.join(',');
    }

    function signature(all) {
      var parts = [];
      for (var i = 0; i < all.length; i++) {
        var m = all[i];
        parts.push([m.id, m.state || '', m.editedAt || '', m.deleted ? 'd' : '', reactionKey(m), m.replyTo ? m.replyTo.id + (m.replyTo.deleted ? 'd' : '') : ''].join(':'));
      }
      return parts.join('|') + '#' + (editing ? editing.id : '') + '#' + members().map(function (m) { return m.id + ':' + m.name; }).join(',');
    }

    // ---------- rows ----------

    /** Wraps each @Name of a member in a span. Text nodes only, anchors are skipped, nothing is parsed as markup. */
    function markMentions(node) {
      var people = members();
      if (people.length === 0) {
        return;
      }
      var names = people.map(function (m) { return m.name; });
      textNodes(node).forEach(function (text) {
        splitMentions(text, names, people);
      });
    }

    function textNodes(node) {
      var out = [];
      for (var i = 0; i < node.childNodes.length; i++) {
        var child = node.childNodes[i];
        if (child.nodeType === 3) {
          out.push(child);
        } else if (child.nodeType === 1 && child.tagName !== 'A') {
          out = out.concat(textNodes(child));
        }
      }
      return out;
    }

    function memberNamed(people, name) {
      for (var i = 0; i < people.length; i++) {
        if (people[i].name.toLowerCase() === name.toLowerCase()) {
          return people[i];
        }
      }
      return null;
    }

    function mentionNode(label, member) {
      var span = element('span', 'ak-room-mention' + (member.id === meId ? ' is-me' : ''), label);
      span.style.setProperty('--mention', colorOf(member.id));
      return span;
    }

    /** Replaces one text node by plain text and mention spans. */
    function splitMentions(text, names, people) {
      var hits = findMentions(text.textContent, names);
      if (hits.length === 0) {
        return;
      }
      var parent = text.parentNode;
      var source = text.textContent;
      var at = 0;
      hits.forEach(function (hit) {
        if (hit.start > at) {
          parent.insertBefore(document.createTextNode(source.slice(at, hit.start)), text);
        }
        parent.insertBefore(mentionNode(source.slice(hit.start, hit.end), memberNamed(people, hit.name)), text);
        at = hit.end;
      });
      if (at < source.length) {
        parent.insertBefore(document.createTextNode(source.slice(at)), text);
      }
      parent.removeChild(text);
    }

    function fillText(node, text) {
      if (AppKit.chatLinks && typeof AppKit.chatLinks.render === 'function') {
        AppKit.chatLinks.render(node, String(text));
      } else {
        node.textContent = String(text);
      }
      markMentions(node);
    }

    function quoteNode(quote) {
      if (quote.deleted) {
        return element('p', 'ak-room-quote is-gone', copy.quoteGone);
      }
      var node = button('ak-room-quote');
      var mine = quote.userId === meId;
      node.style.setProperty('--quote', colorOf(quote.userId || quote.id));
      node.setAttribute('data-quote-id', quote.id);
      node.appendChild(element('strong', '', mine ? copy.you : String(quote.name)));
      node.appendChild(element('span', '', String(quote.snippet)));
      node.addEventListener('click', function () {
        jumpTo(quote.id);
      });
      return node;
    }

    function headerNode(message, mine, live) {
      var head = element('header');
      head.appendChild(element('strong', 'ak-room-name', mine ? copy.you : String(message.userName || '')));
      if (live && typeof opts.react === 'function') {
        var react = button('ak-room-react-btn', '\u263A', copy.react);
        react.setAttribute('aria-expanded', barFor === message.id ? 'true' : 'false');
        react.addEventListener('click', function () {
          toggleBar(message.id, true);
        });
        head.appendChild(react);
      }
      var time = element('time', 'ak-room-time', typeof message.createdAt === 'number' ? formatTime(message.createdAt) : '');
      if (message.editedAt) {
        time.appendChild(element('span', 'ak-room-edited', copy.edited));
      }
      head.appendChild(time);
      return head;
    }

    function editForm(message) {
      var box = element('form', 'ak-room-edit');
      var area = element('textarea', 'ak-room-edit-input');
      area.setAttribute('rows', '2');
      area.setAttribute('aria-label', copy.editLabel);
      area.setAttribute('maxlength', String(maxLength));
      area.value = editing.text;
      var actions = element('div', 'ak-room-edit-actions');
      var cancel = button('ak-room-action ak-room-edit-cancel', copy.cancel);
      var save = element('button', 'ak-room-edit-save', copy.save);
      save.setAttribute('type', 'submit');
      actions.appendChild(cancel);
      actions.appendChild(save);
      box.appendChild(area);
      box.appendChild(actions);
      cancel.addEventListener('click', cancelEdit);
      box.addEventListener('submit', function (event) {
        event.preventDefault();
        saveEdit(message);
      });
      area.addEventListener('input', function () {
        editing.text = area.value;
      });
      area.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancelEdit();
        } else if (enterSends(event, touchUi())) {
          event.preventDefault();
          saveEdit(message);
        }
      });
      return box;
    }

    function pillsNode(message, live) {
      var box = element('div', 'ak-room-pills');
      var reactions = message.reactions || [];
      for (var i = 0; i < reactions.length; i++) {
        box.appendChild(pillNode(message, reactions[i], live));
      }
      return box;
    }

    function pillNode(message, reaction, live) {
      var pill = button('ak-room-pill' + (reaction.mine ? ' is-mine' : ''));
      pill.setAttribute('data-emoji', reaction.emoji);
      pill.setAttribute('aria-pressed', reaction.mine ? 'true' : 'false');
      pill.setAttribute('aria-label', reaction.emoji + ' ' + reaction.count);
      pill.appendChild(element('span', 'ak-room-emoji', reaction.emoji));
      pill.appendChild(element('span', 'ak-room-count', String(reaction.count)));
      pill.disabled = !live || typeof opts.react !== 'function';
      pill.addEventListener('click', function () {
        doReact(message, reaction.emoji);
      });
      return pill;
    }

    function actionsNode(message) {
      var box = element('div', 'ak-room-own');
      var edit = button('ak-room-action ak-room-edit-btn', copy.edit);
      edit.addEventListener('click', function () {
        startEdit(message);
      });
      var del = button('ak-room-action ak-room-delete', copy.del);
      del.addEventListener('click', function () {
        doDelete(message);
      });
      if (typeof opts.edit === 'function') {
        box.appendChild(edit);
      }
      if (typeof opts.remove === 'function') {
        box.appendChild(del);
      }
      return box;
    }

    function barNode(message) {
      var bar = element('div', 'ak-room-bar');
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', copy.react);
      var row = element('div', 'ak-room-bar-row');
      REACTIONS.forEach(function (emoji) {
        var mine = (message.reactions || []).some(function (r) { return r.emoji === emoji && r.mine; });
        var pick = button('ak-room-pick' + (mine ? ' is-mine' : ''), emoji, copy.react + ' ' + emoji);
        pick.setAttribute('aria-pressed', mine ? 'true' : 'false');
        pick.addEventListener('click', function () {
          doReact(message, emoji);
        });
        row.appendChild(pick);
      });
      var actions = element('div', 'ak-room-bar-actions');
      var reply = button('ak-room-act-reply', copy.reply);
      reply.addEventListener('click', function () {
        startReply(message);
      });
      var copyBtn = button('ak-room-act-copy', copy.copy);
      copyBtn.addEventListener('click', function () {
        copyMessage(message);
      });
      actions.appendChild(reply);
      actions.appendChild(copyBtn);
      bar.appendChild(row);
      bar.appendChild(actions);
      return bar;
    }

    function rowNode(message, grouped) {
      var mine = message.userId === meId;
      var state = message.state || '';
      var deleted = !!message.deleted;
      var live = !state && !deleted;
      var cls = 'ak-room-msg' + (mine ? ' is-me' : '') + (grouped ? ' is-grouped' : '') + (state ? ' is-' + state : '') + (deleted ? ' is-deleted' : '');
      var node = element('article', cls);
      node.setAttribute('data-id', message.id);
      node.style.setProperty('--person', colorOf(message.userId));
      node.appendChild(headerNode(message, mine, live));
      if (message.replyTo && !deleted) {
        node.appendChild(quoteNode(message.replyTo));
      }
      if (deleted) {
        node.appendChild(element('p', 'ak-room-gone', copy.deleted));
      } else if (editing && editing.id === message.id) {
        node.appendChild(editForm(message));
      } else {
        var text = element('p', 'ak-room-text');
        fillText(text, message.body);
        node.appendChild(text);
      }
      if (live && barFor === message.id) {
        node.appendChild(barNode(message));
      }
      if (!deleted && (message.reactions || []).length) {
        node.appendChild(pillsNode(message, live));
      }
      if (state === 'pending') {
        node.appendChild(element('div', 'ak-room-note', copy.sending));
      } else if (state === 'failed') {
        wireRetry(node, message);
      } else if (live && mine && !(editing && editing.id === message.id)) {
        node.appendChild(actionsNode(message));
      }
      return node;
    }

    function wireRetry(node, message) {
      node.appendChild(element('div', 'ak-room-note', copy.failed));
      node.setAttribute('role', 'button');
      node.setAttribute('tabindex', '0');
      node.addEventListener('click', function () {
        retry(message);
      });
      node.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
          event.preventDefault();
          retry(message);
        }
      });
    }

    /** Rebuilds the log. Keeps the scroll place unless the list was at the bottom or `stick` asks for it. */
    function render(stick, force) {
      if (destroyed) {
        return;
      }
      var all = items();
      var sig = signature(all);
      if (sig === lastSignature && !stick && !force) {
        return;
      }
      lastSignature = sig;
      var wasNear = nearBottom();
      var top = list.scrollTop;
      var oldEdit = list.querySelector('.ak-room-edit-input');
      var keepFocus = !!oldEdit && document.activeElement === oldEdit;
      if (oldEdit && editing) {
        editing.text = oldEdit.value;
      }
      list.textContent = '';
      if (all.length === 0) {
        list.appendChild(element('div', 'ak-room-empty', copy.empty));
      }
      var now = Date.now();
      var previous = null;
      for (var i = 0; i < all.length; i++) {
        if (needsDayLine(previous, all[i])) {
          list.appendChild(dayNode(all[i].createdAt, now));
        }
        list.appendChild(rowNode(all[i], isGrouped(previous, all[i])));
        previous = all[i];
      }
      list.scrollTop = stick || wasNear ? list.scrollHeight : top;
      pinned = nearBottom();
      afterRender(keepFocus);
    }

    function dayNode(ms, now) {
      var line = element('div', 'ak-room-day');
      line.setAttribute('role', 'separator');
      line.appendChild(element('span', '', dayLabel(ms, now, copy)));
      return line;
    }

    function afterRender(keepFocus) {
      var area = list.querySelector('.ak-room-edit-input');
      if (area && editing && (editing.fresh || keepFocus)) {
        editing.fresh = false;
        area.focus({ preventScroll: true });
        area.setSelectionRange(area.value.length, area.value.length);
      }
      if (barFor) {
        placeBar();
      }
    }

    /** Puts the open bar above the message when there is room there and not below, else below. */
    function placeBar() {
      var row = rowById(barFor);
      var bar = row && row.querySelector('.ak-room-bar');
      if (!bar) {
        return;
      }
      var logBox = list.getBoundingClientRect();
      var rowBox = row.getBoundingClientRect();
      var need = bar.offsetHeight + 8;
      var below = logBox.bottom - rowBox.bottom;
      var above = rowBox.top - logBox.top;
      var up = below < need && above >= need;
      bar.className = 'ak-room-bar ' + (up ? 'is-above' : 'is-below');
      if (!up && below < need) {
        ignoreScrollUntil = Date.now() + 500;
        bar.scrollIntoView({ block: 'nearest' });
      }
      if (barByKey) {
        barByKey = false;
        var first = bar.querySelector('.ak-room-pick');
        if (first) {
          first.focus({ preventScroll: true });
        }
      }
    }

    function cssEscape(value) {
      return window.CSS && window.CSS.escape ? window.CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');
    }

    // ---------- the reaction bar ----------

    function rowById(id) {
      return list.querySelector('.ak-room-msg[data-id="' + cssEscape(id) + '"]');
    }

    /**
     * Opens the bar under or over one message. It is added to the row in place, not through a rebuild of the
     * log, so the row a finger is on stays in the page and its lift still reaches the log.
     */
    function openBar(id, byKey) {
      var message = find(id);
      var row = rowById(id);
      closeBar();
      if (!message || !row) {
        return;
      }
      barFor = id;
      barByKey = !!byKey;
      ignoreScrollUntil = Date.now() + 500;
      row.appendChild(barNode(message));
      var react = row.querySelector('.ak-room-react-btn');
      if (react) {
        react.setAttribute('aria-expanded', 'true');
      }
      placeBar();
    }

    function closeBar() {
      if (!barFor) {
        return false;
      }
      var row = rowById(barFor);
      var bar = row && row.querySelector('.ak-room-bar');
      if (bar) {
        row.removeChild(bar);
      }
      var react = row && row.querySelector('.ak-room-react-btn');
      if (react) {
        react.setAttribute('aria-expanded', 'false');
      }
      barFor = null;
      return true;
    }

    function toggleBar(id, byKey) {
      if (barFor === id) {
        closeBar();
      } else {
        openBar(id, byKey);
      }
    }

    function onDocPointerDown(event) {
      if (barFor && !(event.target && event.target.closest && event.target.closest('.ak-room-bar, .ak-room-react-btn'))) {
        closeBar();
      }
    }

    function onDocKeydown(event) {
      if (event.key === 'Escape' && barFor) {
        closeBar();
      }
    }

    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onDocKeydown);

    function doReact(message, emoji) {
      if (typeof opts.react !== 'function' || destroyed) {
        return;
      }
      var on = !(message.reactions || []).some(function (r) { return r.emoji === emoji && r.mine; });
      message.reactions = toggleReaction(message.reactions || [], emoji);
      barFor = null;
      render(false, true);
      var result;
      try {
        result = opts.react(message.id, emoji, on);
      } catch (e) {
        result = Promise.reject(e);
      }
      Promise.resolve(result).then(function (saved) {
        var next = Array.isArray(saved) ? saved : saved && saved.reactions;
        if (!destroyed && Array.isArray(next)) {
          message.reactions = next;
          render(false);
        }
      }, function () {
        toast(copy.reactFailed, 'error');
        refresh();
      });
    }

    function copyMessage(message) {
      barFor = null;
      render(false, true);
      copyText(String(message.body)).then(function () {
        toast(copy.copied);
      }, function () {});
    }

    // ---------- reply ----------

    function drawReply() {
      replyBox.textContent = '';
      if (!replyTo) {
        return;
      }
      var box = element('div', 'ak-room-reply');
      box.style.setProperty('--person', replyTo.color);
      var text = element('div', 'ak-room-reply-copy');
      text.appendChild(element('strong', '', replyTo.mine ? copy.you : replyTo.name));
      text.appendChild(element('span', '', replyTo.snippet));
      var cancel = button('ak-room-reply-cancel', '\u00D7', copy.cancelReply);
      cancel.addEventListener('mousedown', function (event) {
        event.preventDefault();
      });
      cancel.addEventListener('click', cancelReply);
      box.appendChild(text);
      box.appendChild(cancel);
      replyBox.appendChild(box);
    }

    function startReply(message) {
      var mine = message.userId === meId;
      replyTo = { id: message.id, userId: message.userId, name: String(message.userName || ''), snippet: snippet(message.body), color: colorOf(message.userId), mine: mine };
      barFor = null;
      render(false, true);
      drawReply();
      input.focus({ preventScroll: true });
    }

    /** Drops the reply target. What is typed stays. */
    function cancelReply() {
      replyTo = null;
      drawReply();
      input.focus({ preventScroll: true });
    }

    function jumpTo(id) {
      var row = list.querySelector('.ak-room-msg[data-id="' + cssEscape(id) + '"]');
      if (!row) {
        return;
      }
      var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      ignoreScrollUntil = Date.now() + 1500;
      row.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
      row.classList.remove('is-flash');
      void row.offsetWidth;
      row.classList.add('is-flash');
      clearTimeout(flashTimer);
      flashTimer = setTimeout(function () {
        row.classList.remove('is-flash');
      }, FLASH_MS);
    }

    // ---------- edit and delete ----------

    function startEdit(message) {
      if (editing && editing.busy) {
        return;
      }
      editing = { id: message.id, text: String(message.body), fresh: true, busy: false };
      barFor = null;
      render(false, true);
    }

    function cancelEdit() {
      if (!editing || editing.busy) {
        return;
      }
      editing = null;
      render(false, true);
    }

    function saveEdit(message) {
      var area = list.querySelector('.ak-room-edit-input');
      var text = trim(area ? area.value : editing && editing.text);
      if (!editing || editing.busy || text === '' || codePoints(text) > maxLength) {
        return;
      }
      if (text === message.body) {
        cancelEdit();
        return;
      }
      editing.busy = true;
      var result;
      try {
        result = opts.edit(message.id, text);
      } catch (e) {
        result = Promise.reject(e);
      }
      Promise.resolve(result).then(function (saved) {
        if (destroyed) {
          return;
        }
        var body = saved && typeof saved.body === 'string' ? saved.body : text;
        message.body = body;
        message.editedAt = saved && typeof saved.editedAt === 'number' ? saved.editedAt : Date.now();
        editing = null;
        render(false, true);
      }, function (error) {
        if (destroyed) {
          return;
        }
        editing.busy = false;
        toast(error && error.message ? error.message : copy.editFailed, 'error');
      });
    }

    function doDelete(message) {
      if (typeof opts.remove !== 'function' || !window.confirm(copy.deleteConfirm)) {
        return;
      }
      var result;
      try {
        result = opts.remove(message.id);
      } catch (e) {
        result = Promise.reject(e);
      }
      Promise.resolve(result).then(function () {
        if (destroyed) {
          return;
        }
        message.deleted = true;
        message.body = '';
        message.reactions = [];
        render(false, true);
      }, function (error) {
        toast(error && error.message ? error.message : copy.deleteFailed, 'error');
      });
    }

    // ---------- touch: long press and swipe ----------

    /** Clicks that a long press or a swipe just caused are not taps. */
    function justUsed() {
      return pressFired || Date.now() < suppressUntil;
    }

    function onSuppressClick(event) {
      // A mouse click is never the lift of a finger. Touch and pen clicks (and old browsers that do not say) are checked.
      if (event.pointerType !== 'mouse' && justUsed()) {
        event.stopPropagation();
        event.preventDefault();
      }
    }

    function rowOf(event) {
      var target = event.target;
      if (!target || !target.closest || target.closest('.ak-room-bar, .ak-room-edit')) {
        return null;
      }
      var row = target.closest('.ak-room-msg');
      return row && !row.classList.contains('is-pending') && !row.classList.contains('is-failed') && !row.classList.contains('is-deleted') ? row : null;
    }

    function onPointerDown(event) {
      if (event.pointerType === 'mouse') {
        return;
      }
      var row = rowOf(event);
      if (!row) {
        return;
      }
      var id = row.getAttribute('data-id');
      // A tap that closed an open bar rebuilt the rows, so look the row up again.
      row = list.querySelector('.ak-room-msg[data-id="' + cssEscape(id) + '"]') || row;
      clearTimeout(pressTimer);
      press = { x: event.clientX, y: event.clientY, id: id };
      pressTimer = setTimeout(function () {
        press = null;
        pressFired = true;
        // The lift normally ends this. If it never reports, taps must not stay blocked.
        clearTimeout(pressGuard);
        pressGuard = setTimeout(releasePress, 3000);
        dropSwipe();
        openBar(id, false);
      }, LONG_PRESS_MS);
      swipe = { id: id, x: event.clientX, y: event.clientY, dx: 0, on: false, row: row };
    }

    function onPointerMove(event) {
      var dxNow = 0;
      var dyNow = 0;
      if (press && movedTooFar(event.clientX - press.x, event.clientY - press.y)) {
        endPress();
      }
      if (!swipe) {
        return;
      }
      dxNow = event.clientX - swipe.x;
      dyNow = event.clientY - swipe.y;
      var vertical = swipe.on ? Math.abs(dyNow) > 40 || Math.abs(dyNow) > dxNow : Math.abs(dyNow) > 30 && Math.abs(dyNow) > Math.abs(dxNow) * 2;
      if (vertical) {
        dropSwipe();
        return;
      }
      if (!swipe.on && dxNow > 10 && dxNow > Math.abs(dyNow)) {
        swipe.on = true;
      }
      if (swipe.on) {
        swipe.dx = Math.max(0, Math.min(dxNow, SWIPE_MAX_PX));
        swipe.dy = dyNow;
        swipe.row.style.transform = 'translateX(' + swipe.dx + 'px)';
        swipe.row.classList.toggle('is-swipe-ready', swipeReady(dxNow, dyNow));
      }
    }

    function endPress() {
      clearTimeout(pressTimer);
      press = null;
    }

    function dropSwipe() {
      if (swipe) {
        swipe.row.style.transform = '';
        swipe.row.classList.remove('is-swipe-ready');
        swipe = null;
      }
    }

    /** The finger of a long press lifted: the click that follows it is still not a tap. */
    function releasePress() {
      clearTimeout(pressGuard);
      if (pressFired) {
        pressFired = false;
        suppressUntil = Date.now() + 350;
      }
    }

    function onPointerUp() {
      endPress();
      releasePress();
      var done = swipe;
      var ready = !!done && done.on && swipeReady(done.dx, done.dy || 0);
      dropSwipe();
      if (ready) {
        suppressUntil = Date.now() + 350;
        var message = find(done.id);
        if (message) {
          startReply(message);
        }
      }
    }

    function onPointerCancel() {
      endPress();
      releasePress();
      dropSwipe();
    }

    function onContextMenu(event) {
      if (touchUi() && rowOf(event)) {
        event.preventDefault();
      }
    }

    list.addEventListener('click', onSuppressClick, true);
    list.addEventListener('pointerdown', onPointerDown);
    list.addEventListener('pointermove', onPointerMove);
    list.addEventListener('pointerup', onPointerUp);
    list.addEventListener('pointercancel', onPointerCancel);
    list.addEventListener('contextmenu', onContextMenu);
    // The rows are rebuilt when the bar opens, so the lift may not reach the log. The document hears it.
    document.addEventListener('pointerup', releasePress, true);
    document.addEventListener('pointercancel', releasePress, true);

    // ---------- loading ----------

    function messagesOf(result) {
      var found = Array.isArray(result) ? result : (result && result.messages);
      if (!Array.isArray(found)) {
        return null;
      }
      var out = [];
      for (var i = 0; i < found.length; i++) {
        if (found[i] && typeof found[i].id === 'string') {
          out.push(found[i]);
        }
      }
      return out;
    }

    function setMessages(next) {
      var fresh = Array.isArray(next) ? next : [];
      var ids = {};
      var arrived = false;
      for (var i = 0; i < fresh.length; i++) {
        ids[fresh[i].id] = true;
        if (fresh[i].userId !== meId && !serverIds[fresh[i].id]) {
          arrived = true;
        }
      }
      server = fresh;
      serverIds = ids;
      confirmed = confirmed.filter(function (item) { return !ids[item.id]; });
      render(firstLoad);
      firstLoad = false;
      if (arrived) {
        needsRead = true;
      }
      if (needsRead && !isHidden() && typeof opts.markRead === 'function') {
        needsRead = false;
        try {
          Promise.resolve(opts.markRead()).then(null, function () {});
        } catch (e) {
          // markRead is the app's; a throw there must not stop the chat.
        }
      }
    }

    function refresh() {
      if (destroyed) {
        return Promise.resolve();
      }
      loadId += 1;
      var mine = loadId;
      var result;
      try {
        result = opts.load();
      } catch (e) {
        return Promise.resolve();
      }
      return Promise.resolve(result).then(function (value) {
        var found = messagesOf(value);
        if (!destroyed && mine === loadId && found) {
          setMessages(found);
        }
      }, function () {
        // The app's load shows its own errors. The poller tries again.
      });
    }

    // ---------- sending ----------

    function run(entry) {
      if (destroyed || local.indexOf(entry) < 0) {
        return undefined;
      }
      var result;
      try {
        result = entry.replyTo ? opts.send(entry.body, { replyTo: entry.replyTo.id }) : opts.send(entry.body);
      } catch (e) {
        result = Promise.reject(e);
      }
      return Promise.resolve(result).then(function (saved) {
        if (destroyed) {
          return;
        }
        local.splice(local.indexOf(entry), 1);
        if (saved && typeof saved.id === 'string' && !serverIds[saved.id] && !confirmed.some(function (c) { return c.id === saved.id; })) {
          confirmed.push(saved);
        }
        render(false);
      }, function () {
        if (destroyed) {
          return;
        }
        entry.state = 'failed';
        render(false);
      });
    }

    function enqueue(entry) {
      chain = chain.then(function () {
        return run(entry);
      });
      return chain;
    }

    function retry(entry) {
      if (destroyed || entry.state !== 'failed') {
        return;
      }
      entry.state = 'pending';
      render(false);
      enqueue(entry);
    }

    function sendText(raw) {
      var text = trim(raw);
      if (destroyed || text === '' || codePoints(text) > maxLength) {
        return Promise.resolve();
      }
      localSeq += 1;
      var entry = {
        id: 'local-' + localSeq, state: 'pending', userId: meId, userName: '', body: text, createdAt: Date.now(), reactions: [],
        replyTo: replyTo ? { id: replyTo.id, userId: replyTo.userId, name: replyTo.name, snippet: replyTo.snippet, deleted: false } : null
      };
      replyTo = null;
      drawReply();
      local.push(entry);
      render(true);
      return enqueue(entry);
    }

    // ---------- composer ----------

    function fit() {
      input.style.height = 'auto';
      var height = input.scrollHeight;
      if (height) {
        input.style.height = Math.min(height, INPUT_MAX_PX) + 'px';
      }
    }

    function canSend() {
      var text = trim(input.value);
      return text !== '' && codePoints(text) <= maxLength;
    }

    function syncButton() {
      sendButton.disabled = !canSend();
    }

    function submit() {
      if (!canSend()) {
        return;
      }
      var text = input.value;
      input.value = '';
      closePicker();
      fit();
      syncButton();
      sendText(text);
    }

    function onInput() {
      fit();
      syncButton();
      updatePicker();
    }

    // ---------- the mention picker ----------

    function caretOf() {
      return typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    }

    function closePicker() {
      mention = null;
      picker.setAttribute('hidden', '');
      picker.textContent = '';
      input.removeAttribute('aria-activedescendant');
    }

    /** Opens, refreshes or closes the picker for the "@query" at the caret. Needs members. */
    function updatePicker() {
      var at = mentionAt(input.value, caretOf());
      var people = at ? mentionMatches(members(), at.query, meId) : [];
      if (people.length === 0) {
        closePicker();
        return;
      }
      var same = mention && mention.start === at.start && mention.items.length === people.length;
      mention = { start: at.start, items: people, active: same ? mention.active : 0 };
      drawPicker();
    }

    function optionNode(member, at) {
      var on = mention.active === at;
      var option = element('div', 'ak-room-mention-option' + (on ? ' is-active' : ''));
      option.setAttribute('role', 'option');
      option.setAttribute('id', 'ak-room-mention-' + at);
      option.setAttribute('aria-selected', on ? 'true' : 'false');
      var dot = element('span', 'ak-room-mention-dot');
      dot.style.setProperty('--mention', colorOf(member.id));
      option.appendChild(dot);
      option.appendChild(element('span', 'ak-room-mention-name', member.name));
      // Keep the focus in the textarea so the keyboard stays open.
      option.addEventListener('pointerdown', function (event) { event.preventDefault(); });
      option.addEventListener('mousedown', function (event) { event.preventDefault(); });
      option.addEventListener('click', function () { pickMention(at); });
      return option;
    }

    function drawPicker() {
      picker.textContent = '';
      mention.items.forEach(function (member, at) {
        picker.appendChild(optionNode(member, at));
      });
      picker.removeAttribute('hidden');
      input.setAttribute('aria-activedescendant', 'ak-room-mention-' + mention.active);
      var on = picker.children[mention.active];
      if (on) {
        on.scrollIntoView({ block: 'nearest' });
      }
    }

    function pickMention(at) {
      if (!mention || !mention.items[at]) {
        return;
      }
      var done = insertMention(input.value, mention.start, caretOf(), mention.items[at].name);
      input.value = done.text;
      closePicker();
      input.focus({ preventScroll: true });
      input.setSelectionRange(done.caret, done.caret);
      fit();
      syncButton();
    }

    function moveActive(step) {
      var count = mention.items.length;
      mention.active = (mention.active + step + count) % count;
      drawPicker();
    }

    /** Keys while the picker is open. True when it took the key. Enter is left alone on touch, where it breaks the line. */
    function pickerKey(event) {
      if (!mention || event.isComposing || event.keyCode === 229) {
        return false;
      }
      var key = event.key;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        moveActive(key === 'ArrowDown' ? 1 : -1);
      } else if (key === 'Tab' || (key === 'Enter' && !event.shiftKey && !touchUi())) {
        pickMention(mention.active);
      } else if (key === 'Escape') {
        closePicker();
      } else {
        return false;
      }
      event.preventDefault();
      return true;
    }

    function onKeyup(event) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') {
        updatePicker();
      }
    }

    function onKeydown(event) {
      if (pickerKey(event)) {
        return;
      }
      if (enterSends(event, touchUi())) {
        event.preventDefault();
        submit();
      }
    }

    function onSubmit(event) {
      event.preventDefault();
      submit();
    }

    input.addEventListener('input', onInput);
    input.addEventListener('keydown', onKeydown);
    input.addEventListener('keyup', onKeyup);
    input.addEventListener('click', updatePicker);
    input.addEventListener('blur', closePicker);
    form.addEventListener('submit', onSubmit);

    render(false);

    var timer = opts.poll === false ? null : poller(refresh, typeof opts.pollMs === 'number' ? opts.pollMs : DEFAULT_POLL_MS);
    var first = refresh();
    if (timer) {
      first.then(function () {
        if (!destroyed) {
          timer.start();
        }
      });
    }

    return {
      refresh: refresh,
      destroy: function () {
        if (destroyed) {
          return;
        }
        destroyed = true;
        if (timer) {
          timer.stop();
        }
        clearTimeout(pressTimer);
        clearTimeout(pressGuard);
        clearTimeout(flashTimer);
        list.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onResize);
        if (viewport && viewport.removeEventListener) {
          viewport.removeEventListener('resize', onResize);
        }
        document.removeEventListener('pointerdown', onDocPointerDown, true);
        document.removeEventListener('pointerup', releasePress, true);
        document.removeEventListener('pointercancel', releasePress, true);
        document.removeEventListener('keydown', onDocKeydown);
        input.removeEventListener('input', onInput);
        input.removeEventListener('keydown', onKeydown);
        input.removeEventListener('keyup', onKeyup);
        input.removeEventListener('click', updatePicker);
        input.removeEventListener('blur', closePicker);
        form.removeEventListener('submit', onSubmit);
        if (root.parentNode) {
          root.parentNode.removeChild(root);
        }
      }
    };
  }

  AppKit.chatRoom = { mount: mount, pure: pure };
})();
