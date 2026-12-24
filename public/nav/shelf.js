/** Which side of the Shelf tab was shown last, and where each side lives. Pure, so a unit test can pin it. */
export const SIDE_KEY = "loaner-shelf-side";

/** The two sides in switch order, and the root route of each. Shared keeps #/shelf, Mine keeps #/mine. */
export const SIDES = ["mine", "shared"];
const SIDE_HASH = { mine: "#/mine", shared: "#/shelf" };

/** The root route of a side. An unknown side gives Shared, the landing side. */
export const sideHash = (side) => SIDE_HASH[side] || SIDE_HASH.shared;

/** The side a hash is the root of, else null. */
export const sideForHash = (hash) => SIDES.find((side) => SIDE_HASH[side] === hash) || null;

/** The remembered side, Shared when nothing was saved or storage is unavailable. */
export function readSide(storage) {
  try {
    return storage.getItem(SIDE_KEY) === "mine" ? "mine" : "shared";
  } catch {
    return "shared";
  }
}

/** Remembers `side`. A full or blocked storage is ignored. */
export function saveSide(storage, side) {
  try {
    if (SIDES.includes(side)) storage.setItem(SIDE_KEY, side);
  } catch {
    /* the switch still works for this visit */
  }
}

/** The route a tab opens: Shelf opens the remembered side, every other tab its own root. */
export const tabHash = (id, storage) => (id === "shelf" ? sideHash(readSide(storage)) : `#/${id}`);

/** The tab that is lit for a route tab: Mine screens live under the Shelf tab. */
export const litTab = (tab) => (tab === "mine" ? "shelf" : tab);
