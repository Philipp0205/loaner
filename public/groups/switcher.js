import { icon } from "../icons.js";
import { currentGroup, setGroup, state } from "../state.js";
import { h } from "../util.js";
import { SWITCHER_COPY } from "./copy.js";
import { focusAfter, hasMenu, menuItems, otherUnread } from "./pure.js";

/** The red dot for unread chat. It is decoration, the words for assistive tech follow it. */
const dot = (words) => [h("span", { class: "unread-dot", "aria-hidden": "true" }), h("span", { class: "sr-only" }, ` ${words}`)];

/** One menu row: a button with the group name, the current one marked, a dot when it has unread chat. */
function menuRow(item) {
  return h("button", { type: "button", class: `group-menu-item${item.current ? " on" : ""}`, "data-group-id": item.id, "aria-current": item.current ? "true" : null },
    h("span", { class: "group-menu-name" }, item.name),
    item.unread ? dot(SWITCHER_COPY.unread) : null);
}

/**
 * The group switcher for a screen header. With two or more groups it is a text button with a chevron that opens a
 * popover menu under it. With one group it is the name as plain text. Choosing a group saves it for the whole app
 * (setGroup) and calls `onPick(id)` so the screen can redraw. Closes on a choice, a tap outside, Escape and a route change.
 */
export function groupSwitcher(onPick) {
  const group = currentGroup();
  if (!group) return null;
  if (!hasMenu(state.groups)) {
    return h("div", { class: "group-switch" }, h("span", { class: "group-switch-name", id: "group-switch", "data-group-id": group.id }, group.name));
  }
  const items = menuItems(state.groups, state.chats, group.id);
  const button = h("button", {
    type: "button", id: "group-switch", class: "group-switch-btn", "data-group-id": group.id,
    "aria-haspopup": "true", "aria-expanded": "false", "aria-label": SWITCHER_COPY.buttonLabel(group.name),
  }, h("span", { class: "group-switch-name" }, group.name), icon("chevron"), otherUnread(items) ? dot(SWITCHER_COPY.otherUnread) : null);
  const wrap = h("div", { class: "group-switch" }, button);
  let menu = null;
  let stop = null;

  /** Closes the menu. `refocus` puts focus back on the button, which a tap outside must not do. */
  const close = (refocus) => {
    if (!menu) return;
    menu.remove();
    menu = null;
    stop?.();
    stop = null;
    button.setAttribute("aria-expanded", "false");
    if (refocus) button.focus();
  };

  const choose = (id) => {
    close(true);
    if (id === group.id) return;
    setGroup(id);
    onPick(id);
  };

  const onKey = (event) => {
    if (event.key === "Escape") { event.preventDefault(); close(true); return; }
    const rows = [...menu.querySelectorAll("button")];
    const next = focusAfter(event.key, rows.indexOf(document.activeElement), rows.length);
    if (next !== rows.indexOf(document.activeElement) && next >= 0) { event.preventDefault(); rows[next].focus(); }
  };

  /** Listens for the ways out of the menu while it is open, and returns the function that stops listening. */
  const watch = () => {
    const outside = (event) => { if (!wrap.contains(event.target)) close(false); };
    const leave = (event) => { if (event.relatedTarget && !wrap.contains(event.relatedTarget)) close(false); };
    const away = () => close(false);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey);
    menu.addEventListener("focusout", leave);
    window.addEventListener("hashchange", away);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("hashchange", away);
    };
  };

  const open = () => {
    // Built on each open, so the dots follow the latest poll.
    menu = h("div", { class: "group-menu", role: "group", "aria-label": SWITCHER_COPY.menuLabel }, menuItems(state.groups, state.chats, group.id).map(menuRow));
    menu.addEventListener("click", (event) => {
      const row = event.target.closest("[data-group-id]");
      if (row) choose(row.getAttribute("data-group-id"));
    });
    wrap.append(menu);
    button.setAttribute("aria-expanded", "true");
    stop = watch();
    (menu.querySelector(".on") || menu.querySelector("button")).focus();
  };

  button.addEventListener("click", () => (menu ? close(true) : open()));
  return wrap;
}
