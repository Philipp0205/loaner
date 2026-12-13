import { api } from "../api.js";
import { buildNeeds } from "../mascot/needs.js";
import { needsCounts } from "./pure.js";

/** Fired by app.js after each background poll, so the badge and the bubble refresh without a poller of their own. */
export const POLLED_EVENT = "loaner:polled";

/** Loads incoming requests and the group's wanted posts. A failed call counts as an empty list, so the Shelf never breaks. */
export async function loadNeeds(group) {
  const [incoming, list] = await Promise.all([
    api("GET", "/api/requests").catch(() => ({ requests: [] })),
    api("GET", `/api/groups/${group.id}/wanted`).catch(() => ({ wanted: [] })),
  ]);
  return { counts: needsCounts(incoming.requests, list.wanted), needs: buildNeeds(incoming.requests, list.wanted) };
}
