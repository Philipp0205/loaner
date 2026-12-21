import { api } from "../api.js";
import { photoEl } from "../photo.js";
import { moveBody } from "../offline/pure.js";
import { OFFLINE_COPY } from "../offline/copy.js";
import { isOffline, net } from "../offline/net.js";
import { toastSaved } from "../offline/status.js";
import { showSheet } from "../overlay.js";
import { go } from "../state.js";
import { busy, fmtMoment, h, toast } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { contentsSummary } from "./add/pure.js";
import { palette, placeholderLetter, slotColumns } from "./pure.js";
import { DEFAULT_SIZE, footprintDepth, footprintRatio } from "./sizes.js";
import { isDark } from "./tile.js";

function duration(slot) {
  if (typeof slot?.handedOverAt !== "number") return "";
  return COPY.duration(Math.max(0, Math.floor((Date.now() - slot.handedOverAt) / 86_400_000)));
}

/** Names are text, so h() escapes them. */
function slotLine(insert) {
  return insert.slot && insert.slot.state === "out" ? COPY.slotOut(insert.slot.to.name, duration(insert.slot)) : COPY.slotIn;
}

function gapSheet(insert, rerender) {
  const { slot } = insert;
  let control;
  const error = h("p", { class: "error-text", role: "alert" });
  const hint = h("p", { class: "muted small", "data-gap-offline": "" }, OFFLINE_COPY.needsConnection);
  let working = false;
  const update = () => {
    const offline = isOffline();
    remind.disabled = offline || working;
    returned.disabled = offline || working;
    hint.hidden = !offline;
  };
  const run = async (action) => {
    if (isOffline() || working) return;
    working = true;
    update();
    error.textContent = "";
    try {
      const requestId = action === "remind" ? (slot.itemRequestId || slot.requestId) : slot.requestId;
      await api("POST", `/api/requests/${requestId}/${action}`);
      if (action === "return") {
        control?.close();
        toast(COPY.markedReturned);
        await rerender();
      } else toast(COPY.reminded);
    } catch (e) {
      error.textContent = action === "remind" && e.status === 409 && e.message === "a reminder was already sent today" ? COPY.alreadyReminded : e.message;
    } finally {
      working = false;
      update();
    }
  };
  const remind = h("button", { type: "button", "data-gap-remind": "", onclick: () => run("remind") }, COPY.remind(slot.to.name));
  const returned = h("button", { type: "button", class: "primary", "data-gap-return": "", onclick: () => run("return") }, COPY.markReturned);
  const head = h("div", { class: "ak-sheet-head" }, h("div", { class: "ak-grabber" }));
  const thumb = insert.hasPhoto ? photoEl(insert, "gap-sheet-photo", true) : h("div", { class: "gap-sheet-photo gap-sheet-placeholder" }, placeholderLetter(insert.name));
  const info = h("div", { class: "gap-sheet-info" }, thumb,
    h("div", null, h("h2", { id: "gap-sheet-title" }, insert.name),
      h("p", { class: "muted" }, COPY.gapDetails(slot.to.name, typeof slot.handedOverAt === "number" ? fmtMoment(slot.handedOverAt) : "", duration(slot)))));
  const sheet = h("div", { class: "ak-sheet gap-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "gap-sheet-title", "data-gap-sheet": "" },
    head, h("div", { class: "ak-sheet-scroll" }, info,
      slot.itemRequestId && slot.itemRequestId !== slot.requestId ? h("p", { class: "muted small" }, COPY.boxLoanReturn) : null,
      hint, error, h("div", { class: "gap-sheet-actions" }, remind, returned)));
  update();
  const off = net.on(update);
  control = showSheet(sheet, { head, onClose: off });
  if (!control) off();
}

/** The per-insert button for people who may borrow: Borrow, or Ask when it is out. The owner has none (the picture opens it). */
function slotButton(insert, box) {
  const out = insert.slot && insert.slot.state === "out";
  if (box.mine || insert.mine === true) return null;
  if (out) return h("button", { type: "button", class: "slot-ask", "data-slot-ask": insert.id, onclick: () => go(`#/item/${insert.id}/messages`) }, COPY.ask);
  return h("button", { type: "button", class: "slot-borrow", "data-slot-borrow": insert.id, onclick: () => go(`#/item/${insert.id}`) }, COPY.borrow);
}

/** The owner's Take out button: the insert goes loose, then the box is drawn again. Offline it waits in the outbox. */
function takeOutButton(insert, box, rerender) {
  const out = h("button", { type: "button", "data-take-out": insert.id, onclick: () => busy(out, async () => {
    const result = await api("PUT", `/api/items/${insert.id}/box`, moveBody(insert, null, box.id));
    toastSaved(result, COPY.takenOut);
    await rerender();
  }) }, COPY.takeOut);
  return out;
}

/**
 * The top of a bin: the 480px thumbnail, or a tinted block with the first letter when there is no photo.
 * It is a button: tapping it opens the insert page.
 */
function binPhoto(insert, box, rerender) {
  const inner = insert.hasPhoto ? photoEl(insert, "slot-photo", true) : h("span", { class: "slot-letter", "aria-hidden": "true" }, placeholderLetter(insert.name));
  const open = () => {
    if (box.mine && insert.slot?.state === "out" && insert.slot.requestId && rerender) gapSheet(insert, rerender);
    else go(`#/item/${insert.id}`);
  };
  return h("div", {
    class: `slot-ph${insert.hasPhoto ? "" : " empty"}`, role: "button", tabindex: "0", "data-slot-photo": insert.id,
    "aria-label": COPY.openInsert(insert.name), ...(insert.hasPhoto ? {} : { "data-slot-placeholder": "" }),
    onclick: open,
    onkeydown: (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } },
  }, inner);
}

/** The label strip under the photo: name, state line, the short contents line, and the private tag for the owner. */
function binLabel(insert, box) {
  const held = contentsSummary(insert.contents);
  return h("div", { class: "slot-label" },
    insert.slot?.state === "out" ? h("span", { class: "slot-avatar", "aria-hidden": "true" }, placeholderLetter(insert.slot.to.name)) : null,
    h("strong", { class: "slot-name" }, insert.name),
    h("small", { class: "slot-line" }, slotLine(insert)),
    held ? h("small", { class: "slot-holds", "data-slot-holds": "" }, COPY.holds(held.names, held.more)) : null,
    box.mine && !insert.lendable ? h("span", { class: "slot-tag", "data-slot-private": "" }, COPY.slotPrivate) : null,
  );
}

/** One photo bin of the crate. An insert that is out is dashed and grey. */
function slot(insert, box, rerender) {
  const out = insert.slot && insert.slot.state === "out";
  return h("div", { class: `slot${out ? " out" : ""}`, "data-slot": insert.id, "data-state": out ? "out" : "in" },
    binPhoto(insert, box, rerender),
    binLabel(insert, box),
    slotButton(insert, box),
    box.mine ? takeOutButton(insert, box, rerender) : null,
  );
}

/**
 * The crate seen from above: a frame in the box color with every insert as a tile in a slot. Pure CSS grid, so
 * it scales with the screen. The colors come from the one palette in pure.js.
 */
export function topDown(box, rerender) {
  const out = box.inserts.filter((insert) => insert.slot?.state === "out");
  const p = palette(box.color, isDark());
  const ratio = box.size && box.size !== DEFAULT_SIZE ? `;--td-ratio:${footprintRatio(box.size)};--td-depth:${footprintDepth(box.size)}` : "";
  const frame = h("div", {
    class: `topdown${box.transparent ? " clear" : ""}`, "data-topdown": "", "data-size": box.size || DEFAULT_SIZE, ...(box.transparent ? { "data-transparent": "" } : {}),
    style: `--td-hi:${p.hi};--td-mid:${p.mid};--td-low:${p.low};--td-edge:${p.edge};--td-cols:${slotColumns(box.inserts.length, box.size)}${ratio}`,
  }, box.inserts.map((insert) => slot(insert, box, rerender)));
  const filters = h("div", { class: "box-filters", "aria-label": "Filter box items" });
  const choices = [["all", COPY.boxFilterAll(box.inserts.length)], ["in", COPY.boxFilterIn(box.inserts.length - out.length)], ["out", COPY.boxFilterOut(out.length)]];
  for (const [value, label] of choices) {
    const button = h("button", { type: "button", "data-box-filter": value, "aria-pressed": value === "all" ? "true" : "false", onclick: () => {
      for (const child of filters.children) child.setAttribute("aria-pressed", child === button ? "true" : "false");
      for (const child of frame.children) child.hidden = value !== "all" && child.dataset.state !== value;
    } }, label);
    filters.append(button);
  }
  const names = [...new Set(out.map((insert) => insert.slot.to.name))];
  const joined = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  return h("section", { class: "inside", "data-inside": "" },
    box.virtual ? null : h("div", { class: "box-open-name", "aria-hidden": "true" }, box.name),
    h("div", { class: "inside-head" }, h("h2", null, COPY.insideHeading), h("span", { class: "muted small" }, COPY.topView)),
    box.inserts.length ? filters : null,
    box.inserts.length ? frame : h("p", { class: "muted" }, box.mine ? COPY.emptyBox : COPY.emptyBoxOther),
    out.length ? h("p", { class: "box-out-summary", "data-box-out-summary": "" }, h("span", null, COPY.outCount(out.length)), COPY.outSummary(joined, names.length)) : null,
  );
}
