import { api } from "./api.js";
import { CATEGORIES } from "./categories.js";
import { clearDraft, getDraft } from "./draft.js";
import { DONATION_COPY } from "./donation/copy.js";
import { donationInputValue, hasDonation } from "./donation/label.js";
import { donationFields, parseDonation } from "./donation/parse.js";
import { insertFrame } from "./eurobox/insert.js";
import { boxSavePlan } from "./boxes/pure.js";
import { lendControls } from "./cellar/lend.js";
import { photoEl } from "./photo.js";
import { PHOTO_COPY } from "./photos/copy.js";
import { photoPicker } from "./photos/picker.js";
import { go, stayedPut } from "./state.js";
import { busy, h, toast } from "./util.js";

/** The add and edit form for an item. The Cellar screen itself lives in cellar/screen.js. */
export async function renderItemForm(id) {
  const existing = id ? (await api("GET", `/api/items/${id}`)).item : null;
  if (id && !existing.mine) throw new Error("Only the owner can edit this item.");
  const { shelves } = await api("GET", "/api/cellar");
  const draft = existing ? null : getDraft();
  const name = h("input", { type: "text", id: "item-name", maxlength: "60", required: true, value: existing ? existing.name : "" });
  const category = h("select", { id: "item-category" },
    h("option", { value: "" }, "Choose a category"),
    CATEGORIES.map((c) => h("option", { value: c }, c)));
  category.value = existing ? existing.category || "" : "";
  const note = h("textarea", { id: "item-note", maxlength: "280", placeholder: "Battery lasts about 30 min" });
  note.value = existing ? existing.note : "";
  const picker = photoPicker(existing, draft ? draft.blobs : []);
  const wantsDonation = h("input", { type: "checkbox", id: "item-donation-on", checked: !!(existing && hasDonation(existing)) });
  const amount = h("input", { type: "text", id: "item-donation", maxlength: "60", placeholder: DONATION_COPY.placeholder, value: donationInputValue(existing) });
  const amountField = h("label", { class: "field" }, h("span", null, DONATION_COPY.label), amount);
  const sync = () => amountField.classList.toggle("hidden", !wantsDonation.checked);
  wantsDonation.addEventListener("change", sync);
  sync();
  const lend = lendControls(existing, shelves);
  const error = h("p", { class: "error-text", role: "alert" });
  const save = h("button", { class: "primary block", type: "submit" }, existing ? "Save changes" : "Add item");
  const form = h("form", { class: "stack item-form" },
    h("h1", null, existing ? "Edit item" : "Add an item"),
    h("label", { class: "field" }, h("span", null, "Name"), name),
    h("label", { class: "field" }, h("span", null, "Category"), category),
    h("label", { class: "field" }, h("span", null, "Short note"), note),
    h("div", { class: "field" }, h("span", null, "Photos"), picker.node),
    h("label", { class: "check toggle-row" }, wantsDonation, DONATION_COPY.toggle),
    amountField,
    h("p", { class: "hint" }, DONATION_COPY.hint),
    lend.node,
    error,
    save,
    h("button", { class: "link block", type: "button", onclick: () => { clearDraft(); go("#/mine"); } }, "Cancel"),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const samePlace = stayedPut();
    busy(save, async () => {
      try {
        let fields = donationFields(null);
        if (wantsDonation.checked) {
          const parsed = parseDonation(amount.value);
          if (parsed.error) throw new Error(parsed.error);
          fields = donationFields(parsed);
        }
        const { boxId, ...lendValues } = lend.values();
        const plan = boxSavePlan(existing ? existing.boxId : null, boxId);
        if (!plan.sendShelf) delete lendValues.shelfId;
        const body = { name: name.value, note: note.value, category: category.value || null, ...fields, ...lendValues };
        let itemId = id;
        // Taking an insert out of its box comes first, so its shelf can change in the same save.
        if (existing && plan.box === null) await api("PUT", `/api/items/${id}/box`, { boxId: null });
        if (existing) await api("PATCH", `/api/items/${id}`, body);
        else itemId = (await api("POST", "/api/items", body)).item.id;
        if (plan.box && plan.box !== "keep") await api("PUT", `/api/items/${itemId}/box`, { boxId: plan.box });
        const failed = await syncPhotos(itemId, picker);
        if (!existing) clearDraft();
        if (failed) {
          // The item exists now, so send the person to its edit page to add the photo again, not to a second create.
          toast(PHOTO_COPY.uploadFailed, "error");
          if (samePlace()) go(`#/mine/edit/${itemId}`);
          return;
        }
        toast(existing ? "Saved" : "Item added");
        if (samePlace()) go(`#/item/${itemId}`);
      } catch (e) {
        error.textContent = e.message;
      }
    });
  });
  const parts = [form];
  if (existing) {
    const del = h("button", { class: "danger block", type: "button", style: "margin-top:20px", onclick: () => deleteItem(existing, del) }, "Delete item");
    parts.push(del);
  }
  return h("div", null, parts);
}

/** Deletes the removed photos, then uploads the new ones one at a time. Returns true if any step failed. */
async function syncPhotos(itemId, picker) {
  let failed = false;
  for (const photoId of picker.removed()) {
    try {
      await api("DELETE", `/api/items/${itemId}/photos/${photoId}`);
    } catch {
      failed = true;
    }
  }
  for (const blob of picker.added()) {
    try {
      await api("POST", `/api/items/${itemId}/photos`, undefined, blob);
    } catch {
      failed = true;
    }
  }
  return failed;
}

async function deleteItem(item, button) {
  if (!confirm(`Delete ${item.name}? Open requests for it will be closed.`)) return;
  const samePlace = stayedPut();
  await busy(button, async () => {
    await api("DELETE", `/api/items/${item.id}`);
    toast("Item deleted");
    if (samePlace()) go("#/mine");
  });
}
