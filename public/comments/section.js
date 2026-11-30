import { api } from "../api.js";
import { busy, fmtMoment, h } from "../util.js";
import { COMMENTS_COPY } from "./copy.js";

/** One comment: who, when, the text (kept as text), and a delete control on your own. */
function commentItem(comment, reload) {
  const del = h("button", { type: "button", class: "link", "aria-label": COMMENTS_COPY.deleteLabel, onclick: () => busy(del, async () => {
    await api("DELETE", `/api/comments/${comment.id}`);
    await reload();
  }) }, COMMENTS_COPY.delete);
  return h("li", { "data-comment": comment.id },
    h("strong", null, comment.author.name), " ", h("span", { class: "muted small" }, fmtMoment(comment.createdAt)),
    h("p", { style: "margin:4px 0 0;white-space:pre-wrap" }, comment.text),
    comment.mine ? del : null);
}

/** The Comments section of the item page: the list (oldest first), a compose field and a Post button. */
export function commentsSection(itemId) {
  const mount = h("div", { "data-comments": "" });
  const input = h("textarea", { id: "comment-text", rows: "2", maxlength: String(COMMENTS_COPY.max), "aria-label": COMMENTS_COPY.label, placeholder: COMMENTS_COPY.placeholder });
  const post = h("button", { type: "button", class: "primary", id: "comment-post", onclick: () => busy(post, async () => {
    if (!input.value.trim()) throw new Error(COMMENTS_COPY.emptyError);
    await api("POST", `/api/items/${itemId}/comments`, { text: input.value });
    input.value = "";
    await reload();
  }) }, COMMENTS_COPY.post);
  async function reload() {
    const { comments } = await api("GET", `/api/items/${itemId}/comments`);
    mount.replaceChildren(comments.length
      ? h("ul", { class: "list" }, comments.map((c) => commentItem(c, reload)))
      : h("p", { class: "muted", "data-comments-empty": "" }, COMMENTS_COPY.empty));
  }
  reload().catch(() => {});
  return h("section", { "aria-labelledby": "comments-title" },
    h("h2", { id: "comments-title" }, COMMENTS_COPY.title),
    h("p", { class: "muted small" }, COMMENTS_COPY.order),
    mount, input, h("div", { style: "margin-top:8px" }, post));
}
