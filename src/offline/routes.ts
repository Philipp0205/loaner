import { all } from "../db.js";
import { me, type Route } from "../types.js";

/** Offline routes. The label map lets a phone open a scanned QR of its own boxes with no connection. */
export function offlineRoutes(): Route[] {
  return [
    {
      method: "GET",
      path: "/api/offline/labels",
      handler(req) {
        const user = me(req);
        // Active labels of my boxes only. This never creates a label.
        const rows = all<{ token: string; code: string; box_id: string }>(
          req.ctx.db,
          `SELECT l.token, l.code, l.box_id FROM box_labels l JOIN boxes b ON b.id = l.box_id
           WHERE b.owner_id = ? AND l.revoked_at IS NULL ORDER BY l.created_at, l.token`,
          user.id,
        );
        return { labels: rows.map((row) => ({ token: row.token, code: row.code, boxId: row.box_id })) };
      },
    },
  ];
}
