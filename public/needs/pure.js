import { buildNeeds } from "../mascot/needs.js";
import { actionCount } from "../nav/pure.js";

/**
 * The counts behind the menu: requests that need my action (nav actionCount) and open wanted posts from others
 * that I have not answered (mascot buildNeeds). `total` is the badge. Pure, no DOM.
 */
export function needsCounts(requests, wanted) {
  const asks = actionCount(requests || []);
  const looking = buildNeeds([], wanted).length;
  return { requests: asks, wanted: looking, total: asks + looking };
}

/** The two rows of the sheet, each with its count and the screen it opens. */
export function menuRows(counts) {
  return [
    { key: "requests", count: counts.requests, hash: "#/requests" },
    { key: "wanted", count: counts.wanted, hash: "#/wanted" },
  ];
}

/** The badge text: the count, capped at 99+. */
export function badgeText(count) {
  return count > 99 ? "99+" : String(count);
}

/**
 * What the mascot bubble says: the first need I have not dismissed. Several wanted posts collapse into one
 * summary. Returns { entry, wantedCount } or null when nothing is open.
 */
export function bubbleChoice(needs, dismissed) {
  const open = needs.filter((n) => !dismissed.includes(n.id));
  if (!open.length) return null;
  return { entry: open[0], wantedCount: open.filter((n) => n.kind === "wanted").length };
}
