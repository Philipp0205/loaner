import { api, getToken } from "./api.js";
import { renderGate } from "./gate.js";
import { confirmBanner, emailCard, linkKindFromPath, renderAddEmail, renderLinkPage } from "./email.js";
import { renderBrowse, renderItem } from "./browse.js";
import { renderItemForm } from "./mine.js";
import { renderCellar } from "./cellar/screen.js";
import { renderBox } from "./boxes/screen.js";
import { flying, landFlight } from "./boxes/pull.js";
import { renderLooseCellar, renderLooseShelf } from "./boxes/loose.js";
import { renderLabels } from "./labels/sheet.js";
import { renderLabelLink, renderScan, stopScan } from "./labels/scan.js";
import { renderCamera, stopCamera } from "./camera.js";
import { renderChatTab, renderChat, stopChat } from "./chat/screen.js";
import { totalUnread, UNREAD_EVENT } from "./chat/pure.js";
import { renderRequests } from "./requests.js";
import { renderMessages } from "./messages.js";
import { renderAlerts } from "./alerts.js";
import { renderWanted } from "./wanted/detail.js";
import { renderWantedScreen } from "./needs/ui.js";
import { syncBells } from "./alerts/bell.js";
import { TABS, SCAN_TAB, SHELF_TAB, tabBadges } from "./nav/tabs.js";
import { litTab, saveSide, sideForHash, tabHash } from "./nav/shelf.js";
import { aliasFor, chatLinkGroup } from "./nav/pure.js";
import { arrived, beginNav, manualScroll } from "./scroll/memory.js";
import { renderYou } from "./you.js";
import { goBack } from "./nav/back.js";
import { go, loadGroups, loadMe, redraw, setGroup, state } from "./state.js";
import { h, listsSettled, toast } from "./util.js";
import { icon } from "./icons.js";
import { considerWhatsNew } from "./whats-new-ui.js";
import { REFRESH_COPY } from "./refresh/copy.js";
import { createPullRefresh } from "./refresh/pull.js";
import { canReload } from "./refresh/pure.js";
import { startKeyboardViewport } from "./keyboard/viewport.js";
import { startSync } from "./offline/outbox.js";
import { startOfflineStatus } from "./offline/status.js";
import { prewarm } from "./offline/prewarm.js";

const { AppKit } = window;

startKeyboardViewport();

AppKit.themeColor.start();
AppKit.installPrompt.init({
  appName: "Boxophil",
  iconUrl: "/icons/icon-192.png",
  title: "Install Boxophil",
  text: "Add it to your home screen so it is easy to open.",
  closeLabel: "Not now",
  iosNonSafari: "share-steps",
});

const root = document.getElementById("root");

let currentTab = "shelf";
// Set by a tap on a tab, so the next screen change is a plain switch with no slide.
let tappedTab = false;

/**
 * One tab bar for the whole session. It lives on body (not in #root, which each screen replaces), is added
 * when the main app shows and removed on the sign-in screens. update() moves the highlight and the badge in place.
 * The bar remembers each tab's scroll position, and a second tap on the active tab scrolls it to the top, or
 * returns a tab that is deeper in (an item, a form) to its root.
 */
const bar = AppKit.tabbar({
  tabs: TABS.map(([id, label]) => ({ id, label, icon: icon(id) })),
  active: currentTab,
  onSelect: (id) => {
    // A tap on the active tab still runs go(), which redraws it (the retap refresh).
    if (id !== currentTab) tappedTab = true;
    go(tabHash(id, localStorage));
  },
  onReselect: (id) => {
    const home = tabHash(id, localStorage);
    if ((location.hash || "#/shelf") !== home) go(home);
  },
  scrollTopOnReselect: true,
  rememberScroll: true,
  label: "Main",
  badgeLabel: "unread",
});
// The kit has no hook for a special tab, so the middle one gets a class that layout.css draws as the raised round
// button, and Shelf gets one that makes it twice as wide so Scan stays in the middle.
bar.el.querySelector(`[data-tab="${SCAN_TAB}"]`)?.classList.add("tab-raised");
bar.el.querySelector(`[data-tab="${SHELF_TAB}"]`)?.classList.add("tab-wide");

/**
 * Moves the highlight and refreshes the badges. `active` is null on Alerts (a pushed screen with no tab),
 * which highlights nothing. Mine screens light the Shelf tab. The Chat tab badge is the unread chat total,
 * the bell badge is state.unread.
 */
function updateBar(active = currentTab) {
  currentTab = litTab(active);
  bar.update({ active: currentTab, badge: tabBadges(state.chatUnread) });
  syncBells(state.unread);
}

/** Puts the bar on screen. The highlight moves later, once the new screen is drawn, so the scroll restore finds it. */
function showBar() {
  if (!bar.el.isConnected) document.body.append(bar.el);
  updateBar(currentTab);
}

// The fourth item is how deep the screen sits in its tab: 0 is a tab root. A deeper screen pushes, a shallower one pops.
// Alerts has no tab (null): it opens from the header bell as a pushed screen, and the bar highlights nothing.
// Requests opens from the Shelf header button, so it is one step deeper in the Shelf tab and highlights Shelf.
const ROUTES = [
  [/^#\/shelf$/, "shelf", () => renderBrowse(), 0],
  [/^#\/shelf\/loose$/, "shelf", () => renderLooseShelf(), 1],
  [/^#\/mine\/shelf\/([^/]+)\/loose$/, "mine", (m) => renderLooseCellar(m[1]), 1],
  [/^#\/item\/([^/]+)\/messages\/([^/]+)$/, "shelf", (m) => renderMessages(m[1], m[2]), 2],
  [/^#\/item\/([^/]+)\/messages$/, "shelf", (m) => renderMessages(m[1], null), 2],
  [/^#\/item\/([^/]+)$/, "shelf", (m) => renderItem(m[1]), 1],
  [/^#\/mine$/, "mine", () => renderCellar(), 0],
  [/^#\/mine\/new$/, "mine", () => renderCamera(), 1],
  [/^#\/mine\/new\/form$/, "mine", () => renderItemForm(null), 2],
  [/^#\/mine\/new\/in\/([^/]+)$/, "mine", (m) => renderItemForm(null, { boxId: m[1] }), 2],
  [/^#\/mine\/new\/in\/([^/]+)\/([^/]+)$/, "mine", (m) => renderItemForm(null, { boxId: m[1], insertId: m[2] }), 2],
  [/^#\/mine\/edit\/([^/]+)$/, "mine", (m) => renderItemForm(m[1]), 1],
  [/^#\/box\/([^/]+)$/, "mine", (m) => renderBox(m[1]), 1],
  [/^#\/box\/([^/]+)\/open$/, "mine", (m) => renderBox(m[1], { open: true }), 1],
  [/^#\/box\/([^/]+)\/borrow$/, "mine", (m) => renderBox(m[1], { borrow: true }), 1],
  [/^#\/labels$/, "mine", () => renderLabels(null), 1],
  [/^#\/labels\/([^/]+)$/, "mine", (m) => renderLabels(m[1]), 2],
  [/^#\/scan$/, "scan", () => renderScan(), 0],
  [/^#\/b\/([A-Za-z0-9_-]+)$/, null, (m) => renderLabelLink(m[1]), 1],
  [/^#\/requests$/, "shelf", () => renderRequests(), 1],
  [/^#\/wanted$/, "shelf", () => renderWantedScreen(), 1],
  [/^#\/chat$/, "chat", () => renderChatTab(), 0],
  [/^#\/alerts$/, null, () => renderAlerts(), 1],
  [/^#\/you$/, "you", () => renderYou(), 0],
  [/^#\/group\/([^/]+)\/chat$/, "chat", (m) => renderChat(m[1]), 1],
  [/^#\/wanted\/([^/]+)$/, "shelf", (m) => renderWanted(m[1]), 1],
];

let serial = 0;
let lastDepth = null;
let titleHandle = null;
let swipeHandle = null;
let swipeParent = "#/shelf";

/** Shared state a screen draws from: who I am, the unread badge, my groups. */
async function refreshShared() {
  await loadMe();
  if (!state.user.needsEmail) await loadGroups();
  updateBar();
}

/** Whether a new build may reload the app now (the rules live in refresh/pure.js). */
const reloadAllowed = () =>
  canReload({
    typing: AppKit.sw.isTypingTarget(document.activeElement),
    hash: location.hash || "#/shelf",
    composerText: document.querySelector(".ak-room-input")?.value,
  });

if ("serviceWorker" in navigator) {
  AppKit.sw.register({ url: "/sw.js" }).then((registration) => {
    if (!registration) toast("Offline mode is not available here", "error");
    // A first visit registers after autoReload started: a check makes it watch the new registration.
    else updates.checkNow({ force: true });
  });
}
// One handle: it takes a new build when allowed, and a pull to refresh checks it too.
const updates = AppKit.sw.autoReload({ canReload: reloadAllowed });

/** What a pull does: fresh shared state, then the current screen again, kept up until its lists are fresh. */
async function refreshAll() {
  await refreshShared();
  await show();
  await listsSettled();
}

/** Pull to refresh, bound only while the signed-in main app shows (see show and dropNativeParts). */
const pull = createPullRefresh({
  refreshAll,
  refreshShared,
  updates,
  hash: () => location.hash || "#/shelf",
  onError: () => toast(REFRESH_COPY.failed, "error"),
});

function dropNativeParts() {
  pull.unbind();
  titleHandle?.destroy();
  titleHandle = null;
  swipeHandle?.destroy();
  swipeHandle = null;
  lastDepth = null;
}

/** Edge swipe back, only while a screen is deeper than its tab root. It does nothing outside an installed app. */
function setSwipe(depth, tab, parent) {
  swipeParent = parent || `#/${tab || "shelf"}`;
  if (depth > 0 && !swipeHandle) {
    swipeHandle = AppKit.transition.swipeBack({ onBack: () => goBack(swipeParent) });
  } else if (depth === 0 && swipeHandle) {
    swipeHandle.destroy();
    swipeHandle = null;
  }
}

function directionFor(depth, tapped) {
  if (lastDepth === null || tapped || depth === lastDepth || flying()) return "none";
  return depth > lastDepth ? "push" : "pop";
}

async function show() {
  const mine = ++serial;
  // The pages behind the links in our emails. They work with or without a session on this phone.
  const linkKind = linkKindFromPath();
  if (linkKind) {
    bar.el.remove();
    dropNativeParts();
    root.replaceChildren(renderLinkPage(linkKind));
    return;
  }
  if (!getToken() || /^\/join\//.test(location.pathname)) {
    bar.el.remove();
    dropNativeParts();
    root.replaceChildren(await renderGate());
    return;
  }
  try {
    if (!state.user) {
      await loadMe();
      if (!state.user.needsEmail) await loadGroups();
    }
  } catch (error) {
    if (error.status !== 401) root.replaceChildren(h("main", { class: "page" }, h("p", { class: "error-text" }, error.message), h("button", { onclick: () => location.reload() }, "Try again")));
    return;
  }
  // An account from before email was required adds one first. Nothing else loads until it has.
  if (state.user.needsEmail) {
    bar.el.remove();
    dropNativeParts();
    root.replaceChildren(renderAddEmail(show));
    return;
  }
  startSync();
  startOfflineStatus();
  // A bare address opens the remembered Shelf side. Old names (#/browse, #/cellar) are replaced by the new ones, so old links and alerts keep working.
  const hash = location.hash || tabHash(SHELF_TAB, localStorage);
  const renamed = aliasFor(hash);
  if (renamed) {
    location.replace(renamed);
    return;
  }
  // A chat link (from an alert or a push) selects that group and opens the Chat tab. A group that is not mine
  // keeps its own route, which shows the usual error.
  const linked = chatLinkGroup(hash);
  if (linked && state.groups.some((group) => group.id === linked)) {
    setGroup(linked);
    location.replace("#/chat");
    return;
  }
  const found = ROUTES.map(([pattern, tab, view, depth]) => [pattern.exec(hash), tab, view, depth]).find(([match]) => match);
  if (!found) {
    location.replace("#/shelf");
    return;
  }
  const [match, tab, view, depth] = found;
  stopCamera();
  stopScan();
  stopChat();
  const tapped = tappedTab;
  tappedTab = false;
  // Remember where the screen we leave was scrolled, before anything below changes the page.
  const kind = beginNav(tapped);
  const direction = directionFor(depth, tapped);
  // The old screen stays up while the next one loads. Only a first paint shows the spinner.
  if (!root.querySelector(".ak-screen")) {
    root.replaceChildren(h("main", { class: "page" }, h("div", { class: "spinner" }, "Loading...")));
  }
  showBar();
  pull.bind();
  let screen;
  try {
    screen = await view(match);
  } catch (error) {
    screen = h("div", null, h("p", { class: "error-text", role: "alert" }, error.message || "Something went wrong"), h("button", { onclick: show }, "Try again"));
  }
  if (mine !== serial) return;
  await AppKit.transition.go(() => {
    if (mine !== serial) return;
    titleHandle?.destroy();
    titleHandle = null;
    root.replaceChildren(h("main", { class: "page ak-screen" }, confirmBanner(), screen));
    // Moving the highlight restores the scroll the tab had, for a tab tap. Going back restores the scroll the
    // screen had when it was left. Anything else starts at the top (see scroll/memory.js).
    // A screen can name its own tab (a box page is under Cellar for the owner and Shelf for anyone else).
    const shownTab = screen.dataset?.tab || tab;
    updateBar(shownTab);
    // A Shelf root (Mine or Shared) is remembered, so the Shelf tab opens the side you left.
    if (depth === 0 && sideForHash(hash)) saveSide(localStorage, sideForHash(hash));
    arrived(kind, hash, root);
    const title = root.querySelector(".ak-large-title");
    if (title) titleHandle = AppKit.largeTitle(title, { navbar: root.querySelector(".ak-navbar") });
    lastDepth = depth;
    setSwipe(depth, shownTab, screen.dataset?.parent);
    pull.screenShown();
    landFlight(root);
  }, { direction });
  if (mine !== serial) return;
  considerWhatsNew();
  // Keep the cellar on this phone while there is a connection, once the Shelf or the Cellar has drawn.
  if (hash === "#/shelf" || hash === "#/mine") prewarm();
}

/**
 * One GET /api/me keeps the bell badge fresh and notices when the address was confirmed elsewhere,
 * without redrawing the screen. One GET /api/chats does the same for the Chat tab badge.
 * Skipped while the page is hidden.
 */
async function pollUnread() {
  if (!getToken() || !state.user || document.hidden) return;
  try {
    const me = await api("GET", "/api/me");
    const chatUnread = await pollChat();
    if (me.unread !== state.unread || chatUnread !== state.chatUnread) {
      state.unread = me.unread;
      state.chatUnread = chatUnread;
      updateBar();
    }
    if (me.user.emailVerifiedAt && state.user && !state.user.emailVerifiedAt) {
      state.user = me.user;
      showConfirmed();
    }
    // The Shelf mascot listens, so its bubble follows this poll and needs no poller of its own.
    document.dispatchEvent(new Event("loaner:polled"));
  } catch {
    /* a missed poll is fine */
  }
}

/** The unread group chat total now, or what we had if the call fails. The list is kept for the switcher's unread dots. */
async function pollChat() {
  try {
    const { chats } = await api("GET", "/api/chats");
    state.chats = chats;
    return totalUnread(chats);
  } catch {
    return state.chatUnread;
  }
}

/** The address was just confirmed: drop the banner and refresh the You tab email card in place, with no reload. */
function showConfirmed() {
  const banner = document.getElementById("confirm-banner");
  if (banner) banner.remove();
  const card = document.getElementById("email-card");
  if (card) card.replaceWith(emailCard(() => redraw("#/you")));
}

const waitingForConfirm = () => !!state.user && !!state.user.email && !state.user.emailVerifiedAt;

window.addEventListener("hashchange", show);
manualScroll();
setInterval(pollUnread, 30_000);
// A lighter check while the banner is up, so confirming on another phone shows here within seconds.
setInterval(() => waitingForConfirm() && pollUnread(), 6_000);
document.addEventListener("visibilitychange", pollUnread);
document.addEventListener(UNREAD_EVENT, () => updateBar());
window.addEventListener("focus", pollUnread);

show();
