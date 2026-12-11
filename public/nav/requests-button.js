import { api } from "../api.js";
import { go } from "../state.js";
import { h } from "../util.js";
import { NAV_COPY } from "./copy.js";
import { actionCount } from "./pure.js";

/**
 * The Requests button for the Shelf header. It opens #/requests and carries a count badge of what needs my
 * action. The badge fills in once the count is fetched, so the Shelf never waits for it.
 */
export function requestsButton() {
  const badge = h("span", { class: "ak-badge req-badge", role: "img", "data-requests-count": "", hidden: true });
  const button = h("button", { type: "button", class: "req-btn", "data-requests-button": "", onclick: () => go("#/requests") }, NAV_COPY.requests, badge);
  api("GET", "/api/requests")
    .then(({ requests }) => {
      const count = actionCount(requests);
      badge.hidden = count === 0;
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.setAttribute("aria-label", NAV_COPY.requestsLabel(count));
    })
    .catch(() => {});
  return button;
}
