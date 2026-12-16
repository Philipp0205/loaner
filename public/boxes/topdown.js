import { api } from "../api.js";
import { photoEl } from "../photo.js";
import { moveBody } from "../offline/pure.js";
import { toastSaved } from "../offline/status.js";
import { go } from "../state.js";
import { busy, h } from "../util.js";
import { BOXES_COPY as COPY } from "./copy.js";
import { contentsSummary } from "./add/pure.js";
import { palette, placeholderLetter, slotColumns } from "./pure.js";
import { DEFAULT_SIZE, footprintDepth, footprintRatio } from "./sizes.js";
import { isDark } from "./tile.js";

/** "out · Jonas" for an insert that is out, "in the box" otherwise. Names are text, so h() escapes them. */
function slotLine(insert) {
  return insert.slot && insert.slot.state === "out" ? COPY.slotOut(insert.slot.to.name) : COPY.slotIn;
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
 * The square top of a bin: the 480px thumbnail, or a tinted block with the first letter when there is no photo.
 * It is a button: tapping it opens the insert page.
 */
function binPhoto(insert) {
  const inner = insert.hasPhoto ? photoEl(insert, "slot-photo", true) : h("span", { class: "slot-letter", "aria-hidden": "true" }, placeholderLetter(insert.name));
  return h("div", {
    class: `slot-ph${insert.hasPhoto ? "" : " empty"}`, role: "button", tabindex: "0", "data-slot-photo": insert.id,
    "aria-label": COPY.openInsert(insert.name), ...(insert.hasPhoto ? {} : { "data-slot-placeholder": "" }),
    onclick: () => go(`#/item/${insert.id}`),
    onkeydown: (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); go(`#/item/${insert.id}`); } },
  }, inner);
}

/** The label strip under the photo: name, state line, the short contents line, and the private tag for the owner. */
function binLabel(insert, box) {
  const held = contentsSummary(insert.contents);
  return h("div", { class: "slot-label" },
    h("strong", { class: "slot-name" }, insert.name),
    h("small", { class: "slot-line" }, slotLine(insert)),
    held ? h("small", { class: "slot-holds", "data-slot-holds": "" }, COPY.holds(held.names, held.more)) : null,
    box.mine && !insert.lendable ? h("span", { class: "slot-tag", "data-slot-private": "" }, COPY.slotPrivate) : null,
  );
}

/** One photo bin of the crate: square photo, label strip, then the buttons. An insert that is out is dashed and grey. */
function slot(insert, box, rerender) {
  const out = insert.slot && insert.slot.state === "out";
  return h("div", { class: `slot${out ? " out" : ""}`, "data-slot": insert.id, "data-state": out ? "out" : "in" },
    binPhoto(insert),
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
  const p = palette(box.color, isDark());
  const ratio = box.size && box.size !== DEFAULT_SIZE ? `;--td-ratio:${footprintRatio(box.size)};--td-depth:${footprintDepth(box.size)}` : "";
  const frame = h("div", {
    class: `topdown${box.transparent ? " clear" : ""}`, "data-topdown": "", "data-size": box.size || DEFAULT_SIZE, ...(box.transparent ? { "data-transparent": "" } : {}),
    style: `--td-hi:${p.hi};--td-mid:${p.mid};--td-low:${p.low};--td-edge:${p.edge};--td-cols:${slotColumns(box.inserts.length, box.size)}${ratio}`,
  }, box.inserts.map((insert) => slot(insert, box, rerender)));
  return h("section", { class: "inside", "data-inside": "" },
    h("div", { class: "inside-head" }, h("h2", null, COPY.insideHeading), h("span", { class: "muted small" }, COPY.topView)),
    box.inserts.length ? frame : h("p", { class: "muted" }, box.mine ? COPY.emptyBox : COPY.emptyBoxOther),
  );
}
