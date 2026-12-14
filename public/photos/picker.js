import { downscale, photoElAt } from "../photo.js";
import { h, toast } from "../util.js";
import { PHOTO_COPY, pickerCount } from "./copy.js";
import { openCameraOverlay } from "../camera.js";
import { pickOutcome, slotsLeft } from "./pure.js";

/**
 * The photo editor in the item form: thumbnails with a remove button, and a multiple file input.
 * `existing` is the item when editing (its saved photos show first), or null. Removals wait for Save.
 * Returns { node, added(), removed(), count() }: the new blobs, the saved photo ids to delete, and the total shown.
 */
export function photoPicker(existing, startBlobs = []) {
  const entries = [
    ...(existing && existing.photoIds ? existing.photoIds.map((id) => ({ id })) : []),
    ...startBlobs.map((blob) => ({ blob })),
  ];
  const removedIds = [];
  const grid = h("div", { class: "picker-grid", "data-picker": "" });
  const count = h("p", { class: "hint picker-count", role: "status" });
  const input = h("input", { type: "file", id: "item-photo", accept: "image/*", multiple: true, "aria-label": PHOTO_COPY.addPhotos });

  const take = h("button", { id: "item-take-photo", class: "picker-take", type: "button" }, PHOTO_COPY.takePhoto);

  const thumb = (entry) => (entry.id
    ? photoElAt(existing, entry.id, "preview")
    : h("img", { class: "preview", alt: "New photo preview", src: (entry.url ||= URL.createObjectURL(entry.blob)) }));

  function draw() {
    grid.replaceChildren(...entries.map((entry, index) => h("div", { class: "picker-item" },
      thumb(entry),
      h("button", { class: "picker-remove", type: "button", "aria-label": `${PHOTO_COPY.removePhoto} ${index + 1}`, onclick: () => remove(entry) }, "\u00d7"),
    )));
    count.textContent = entries.length ? pickerCount(entries.length) : PHOTO_COPY.noPhotos;
    input.disabled = take.disabled = slotsLeft(entries.length) === 0;
  }

  function remove(entry) {
    if (entry.id) removedIds.push(entry.id);
    entries.splice(entries.indexOf(entry), 1);
    draw();
  }

  /** Adds ready blobs (from the camera) and redraws. */
  function add(blobs) {
    for (const blob of blobs) entries.push({ blob });
    draw();
  }

  // Shrinks the picked files and adds the ones that fit. A bad file is reported and the rest are kept.
  input.addEventListener("change", async () => {
    const files = Array.from(input.files);
    input.value = "";
    const { kept, notice } = pickOutcome(files, entries.length);
    if (notice) toast(PHOTO_COPY[notice]);
    for (const file of kept) {
      try {
        entries.push({ blob: await downscale(file) });
      } catch (e) {
        toast(e.message, "error");
      }
    }
    draw();
  });

  take.addEventListener("click", () => openCameraOverlay({ have: entries.length, onPhotos: add }));

  draw();
  return {
    node: h("div", { class: "picker" }, grid, count, h("div", { class: "picker-actions" }, take, input)),
    add,
    added: () => entries.filter((entry) => entry.blob).map((entry) => entry.blob),
    removed: () => [...removedIds],
    count: () => entries.length,
    /** Drops every shown photo (new ones only, no saved photo is marked removed). For a form that starts over. */
    clear: () => { entries.length = 0; draw(); },
  };
}
