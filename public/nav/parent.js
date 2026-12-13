/** Where Back goes when there is no earlier screen of ours to return to (a deep link, a notification, a reload). */

/** The screen above an item: its insert when it sits in one, else its box when I may see it, else my Cellar (owner) or the loose box on the Shelf. */
export function itemParent(item) {
  if (item.insertId) return `#/item/${item.insertId}`;
  if (item.boxId) return `#/box/${item.boxId}`;
  return item.mine ? "#/mine" : "#/shelf/loose";
}

/** The screen above a box: the Cellar for the owner, the Shelf for everyone else. */
export function boxParent(box) {
  return box.mine ? "#/mine" : "#/shelf";
}
