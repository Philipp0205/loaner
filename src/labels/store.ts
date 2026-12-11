import { newLabelCode, newLabelToken } from "../code.js";
import { get, run, tx } from "../db.js";
import { boxById, boxSharedWith, requireBox, type BoxRow } from "../boxes/store.js";
import { HttpError, type Ctx } from "../types.js";

export type LabelRow = { token: string; code: string; box_id: string; created_at: number; revoked_at: number | null };

/** Codes are typed by hand: upper case, with spaces and dashes ignored. */
export function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/[\s-]+/g, "");
}

/** The active (not revoked) label of a box, if it has one. */
export function activeLabel(ctx: Ctx, boxId: string): LabelRow | undefined {
  return get<LabelRow>(ctx.db, "SELECT * FROM box_labels WHERE box_id = ? AND revoked_at IS NULL", boxId);
}

/** Inserts a new active label. A code clash with another active label (rare) is retried with a new code. */
function insertLabel(ctx: Ctx, boxId: string): LabelRow {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = newLabelCode();
    const taken = get(ctx.db, "SELECT 1 AS x FROM box_labels WHERE code = ? AND revoked_at IS NULL", code);
    if (taken) continue;
    const token = newLabelToken();
    run(ctx.db, "INSERT INTO box_labels (token, code, box_id, created_at, revoked_at) VALUES (?, ?, ?, ?, NULL)", token, code, boxId, ctx.now());
    return get<LabelRow>(ctx.db, "SELECT * FROM box_labels WHERE token = ?", token)!;
  }
  throw new HttpError(500, "could not make a label code");
}

/** The owner's active label for a box, made on first use. A box has exactly one active label. One transaction. */
export function labelFor(ctx: Ctx, userId: string, boxId: string): LabelRow {
  return tx(ctx.db, () => {
    const box = requireBox(ctx, userId, boxId);
    return activeLabel(ctx, box.id) ?? insertLabel(ctx, box.id);
  });
}

/** Switches the old sticker off (revoked_at) and makes a new label, in one transaction. */
export function reprintLabel(ctx: Ctx, userId: string, boxId: string): LabelRow {
  return tx(ctx.db, () => {
    const box = requireBox(ctx, userId, boxId);
    run(ctx.db, "UPDATE box_labels SET revoked_at = ? WHERE box_id = ? AND revoked_at IS NULL", ctx.now(), box.id);
    return insertLabel(ctx, box.id);
  });
}

/** The box an active label points at if the viewer may see it (owner, or a member it is shared with), else undefined. */
function visibleBox(ctx: Ctx, viewerId: string, label: LabelRow | undefined): BoxRow | undefined {
  if (!label) return undefined;
  const box = boxById(ctx, label.box_id);
  if (!box) return undefined;
  return box.owner_id === viewerId || boxSharedWith(ctx, viewerId, box.id) ? box : undefined;
}

/** Resolves a token for a viewer. Unknown, revoked and hidden all look the same: undefined. */
export function boxForToken(ctx: Ctx, viewerId: string, token: string): BoxRow | undefined {
  return visibleBox(ctx, viewerId, get<LabelRow>(ctx.db, "SELECT * FROM box_labels WHERE token = ? AND revoked_at IS NULL", token));
}

/** Resolves a typed code (any case, spaces and dashes ignored) for a viewer. */
export function boxForCode(ctx: Ctx, viewerId: string, typed: string): BoxRow | undefined {
  return visibleBox(ctx, viewerId, get<LabelRow>(ctx.db, "SELECT * FROM box_labels WHERE code = ? AND revoked_at IS NULL", normalizeCode(typed)));
}
