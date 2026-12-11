/** Old routes that still work. Each one is replaced by its new name, so old links, alerts and push taps keep landing. */
const ALIASES = { "#/browse": "#/shelf", "#/cellar": "#/mine" };

/** The hash to show instead of `hash` when it is an old name, else null. Pure so a unit test can pin it. */
export function aliasFor(hash) {
  return ALIASES[hash] || null;
}

/**
 * The group id in a chat link (#/group/<id>/chat), else null. App.js selects that group and shows the Chat tab,
 * so links from alerts and push open that group's chat and make it the selected group.
 */
export function chatLinkGroup(hash) {
  const match = /^#\/group\/([^/]+)\/chat\/?$/.exec(hash);
  return match ? match[1] : null;
}

/**
 * How many requests need my action: pending ones on my items and boxes (I must answer) plus approved ones
 * (I must hand over). `incoming` is the list from GET /api/requests, which holds parent rows only.
 */
export function actionCount(incoming) {
  return incoming.filter((r) => r.status === "pending" || r.status === "approved").length;
}
