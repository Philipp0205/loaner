import { api } from "./api.js";
import { BOXES_COPY } from "./boxes/copy.js";
import { palette } from "./boxes/pure.js";
import { isDark } from "./boxes/tile.js";
import { messageButton } from "./messages.js";
import { photoEl } from "./photo.js";
import { go, redraw, state } from "./state.js";
import { busy, emptyState, fmtDate, fmtRange, h, toast } from "./util.js";
import { tabHead } from "./alerts/bell.js";
import { icon } from "./icons.js";
import { NAV_COPY } from "./nav/copy.js";

const LABEL = { pending: "Waiting", approved: "Approved", declined: "Declined", cancelled: "Cancelled", lent: "Lent out", returned: "Returned" };

/** A small crate-colored chip for a box request, in place of an item photo. The color comes from the one palette. */
function boxChip(box) {
  const p = palette(box.color, isDark());
  return h("span", { class: "box-chip", "data-box-chip": box.color, "aria-hidden": "true", style: `background:linear-gradient(${p.top},${p.low});border-color:${p.edge}` });
}

/** The card title: who wants what, for an item or for a whole box. */
function cardTitle(r, role) {
  if (r.box) return role === "owner" ? BOXES_COPY.boxWants(r.borrower.name, BOXES_COPY.boxRequest(r.box.name, r.box.inserts)) : BOXES_COPY.boxFrom(BOXES_COPY.boxRequest(r.box.name, r.box.inserts), r.owner.name);
  return role === "owner" ? `${r.borrower.name} wants ${r.item.name}` : `${r.item.name} from ${r.owner.name}`;
}

/**
 * One request. role is "owner" (sees Approve/Decline/Handed over/Returned) or "borrower" (sees Cancel).
 * `after` runs once an action has succeeded, to redraw. A box request shows a crate chip and the insert count,
 * and its buttons act on the whole loan.
 */
export function requestCard(r, role, after) {
  const who = cardTitle(r, role);
  const late = r.status === "lent" && r.until < state.today;
  const reply = h("input", { type: "text", maxlength: "280", "aria-label": "Reply (optional)", placeholder: "Reply (optional)" });
  const card = h("article", { class: "card", "data-request": r.id, "data-status": r.status, "data-box-request": r.box ? r.box.id : null },
    h("div", { class: "req-head" },
      h("div", { class: "thumb" }, r.box ? boxChip(r.box) : photoEl(r.item, "", true)),
      h("div", { class: "grow" },
        h("h3", null, who),
        h("p", { class: "req-meta" }, r.status === "lent" ? [h("span", { class: `due${late ? " late" : ""}` }, `due ${fmtDate(r.until)}`), ` \u00b7 from ${fmtDate(r.from)}`] : fmtRange(r.from, r.until)),
        h("span", { class: `pill ${late ? "late" : r.status}` }, late ? "Overdue" : LABEL[r.status] || r.status),
      ),
    ),
    r.message ? h("p", { class: "quote" }, `"${r.message}"`) : null,
    r.reply ? h("p", { class: "reply" }, `Reply: "${r.reply}"`) : null,
    r.autoDeclined ? h("p", { class: "reply" }, "Someone else got these dates.") : null,
  );
  const actions = actionsFor(r, role, reply, after);
  if (role === "owner" && r.status === "pending") card.append(h("label", { class: "field", style: "margin:12px 0 0" }, h("span", null, "Reply"), reply));
  // Both sides open the same (item, borrower) thread. A box loan has no thread.
  if (!r.box) actions.push(messageButton(r.item.id, role === "owner" ? r.borrower.id : null, r.unreadMessages));
  card.append(h("div", { class: "acts" }, actions));
  return card;
}

function actionButton(label, kind, path, body, after, extra = {}) {
  const button = h("button", { type: "button", class: kind, onclick: () => busy(button, async () => {
    const result = await api("POST", path, body && body());
    if (extra.toast) toast(extra.toast);
    // An approve can leave out inserts of a box that became busy meanwhile. Say which.
    if (result && result.dropped && result.dropped.length) toast(BOXES_COPY.droppedNote(result.dropped.map((d) => d.name)));
    await after();
  }) }, label);
  return button;
}

export function actionsFor(r, role, reply, after) {
  const base = `/api/requests/${r.id}`;
  const text = () => ({ reply: reply ? reply.value : "" });
  if (role === "owner") {
    if (r.status === "pending") return [actionButton("Decline", "", `${base}/decline`, text, after), actionButton("Approve", "primary", `${base}/approve`, text, after, { toast: "Approved" })];
    if (r.status === "approved") return [actionButton("Handed over", "primary", `${base}/handover`, null, after, { toast: "Marked as handed over" })];
    if (r.status === "lent") return [actionButton("Returned", "primary", `${base}/return`, null, after, { toast: "Marked as returned" })];
    return [];
  }
  if (r.status === "pending" || r.status === "approved") return [actionButton("Cancel request", "", `${base}/cancel`, null, after)];
  return [];
}

/** The Requests screen header: a back button to the Shelf, where it opens from, then the title and the bell. */
function requestsHead() {
  const back = h("button", { class: "icon-btn", type: "button", id: "requests-back", "aria-label": NAV_COPY.back, onclick: () => go("#/shelf") }, icon("back"));
  return tabHead(NAV_COPY.requests, back);
}

export async function renderRequests() {
  const rerender = () => redraw("#/requests");
  const [incoming, outgoing] = await Promise.all([api("GET", "/api/requests"), api("GET", "/api/requests?role=outgoing")]);
  const open = (list) => list.requests.filter((r) => ["pending", "approved"].includes(r.status));
  const onLoan = [...incoming.requests.filter((r) => r.status === "lent").map((r) => [r, "owner"]), ...outgoing.requests.filter((r) => r.status === "lent").map((r) => [r, "borrower"])];
  const closed = (list) => list.requests.filter((r) => !["pending", "approved", "lent"].includes(r.status));
  const label = (text) => h("h2", { class: "label" }, text);
  const parts = [requestsHead(), label("On your items")];
  parts.push(open(incoming).length ? open(incoming).map((r) => requestCard(r, "owner", rerender)) : h("p", { class: "muted" }, "No open requests on your items."));
  parts.push(label("Your requests"));
  parts.push(open(outgoing).length ? open(outgoing).map((r) => requestCard(r, "borrower", rerender)) : h("p", { class: "muted" }, "You have not asked to borrow anything right now."));
  if (onLoan.length) parts.push(label("On loan"), onLoan.map(([r, role]) => requestCard(r, role, rerender)));
  const old = [...closed(incoming).map((r) => [r, "owner"]), ...closed(outgoing).map((r) => [r, "borrower"])];
  if (old.length) {
    parts.push(label("Earlier"), old.slice(0, 20).map(([r, role]) => requestCard(r, role, rerender)));
  }
  if (!incoming.requests.length && !outgoing.requests.length) {
    return h("div", null, requestsHead(), emptyState("No requests yet", "When you ask to borrow something, or a friend asks for one of your items, it shows up here."));
  }
  return h("div", null, parts);
}
