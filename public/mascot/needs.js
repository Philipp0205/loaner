/**
 * Turns the incoming requests and the group's wanted posts into the list of things someone needs from me.
 * Pending requests on my items or boxes come first (they wait for my answer), then open wanted posts from
 * other members that I have not answered. Each entry is plain data: { id, kind, ... }. Pure, no DOM.
 */
export function buildNeeds(requests, wanted) {
  const asks = (requests || [])
    .filter((r) => r.status === "pending")
    .map((r) => ({
      id: `req:${r.id}`,
      kind: "request",
      who: r.borrower.name,
      thing: r.box ? r.box.name : r.item.name,
      from: r.from,
      until: r.until,
    }));
  const looking = (wanted || [])
    .filter((w) => !w.mine && !w.replied && !w.closedAt)
    .map((w) => ({ id: `wanted:${w.id}`, kind: "wanted", who: w.author.name, text: w.text, wantedId: w.id }));
  return [...asks, ...looking];
}
