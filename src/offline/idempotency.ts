import { get, run } from "../db.js";
import { HttpError, Reply, type Ctx } from "../types.js";

const WEEK = 7 * 86_400_000;

type Stored = { status: number; body: string };

/** True for a key a phone made with crypto.randomUUID (8 to 100 letters, digits, dash, underscore). */
export function validKey(key: string): boolean {
  return /^[A-Za-z0-9_-]{8,100}$/.test(key);
}

/** The stored reply for this person and key, or null. A key reused for another method or path is a 422. */
export function recall(ctx: Ctx, userId: string, key: string, method: string, path: string): { status: number; body: unknown } | null {
  const row = get<Stored & { method: string; path: string }>(
    ctx.db,
    "SELECT method, path, status, body FROM idempotency_keys WHERE user_id = ? AND key = ?",
    userId,
    key,
  );
  if (!row) return null;
  if (row.method !== method || row.path !== path) throw new HttpError(422, "that key was used for another request");
  return { status: row.status, body: JSON.parse(row.body) };
}

/** Deletes keys older than 7 days. */
export function prune(ctx: Ctx): void {
  run(ctx.db, "DELETE FROM idempotency_keys WHERE created_at < ?", ctx.now() - WEEK);
}

/** Stores the JSON reply for a key (the first one wins) and prunes old keys. */
export function remember(ctx: Ctx, userId: string, key: string, method: string, path: string, status: number, body: unknown): void {
  run(
    ctx.db,
    "INSERT OR IGNORE INTO idempotency_keys (user_id, key, method, path, status, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    userId,
    key,
    method,
    path,
    status,
    JSON.stringify(body ?? null),
    ctx.now(),
  );
  prune(ctx);
}

/**
 * Runs a write once per Idempotency-Key. A repeat gets the stored reply and the handler does not run.
 * Successes and 4xx errors are stored (not 429 or 5xx, those are worth retrying). No header: just runs.
 */
export async function once(ctx: Ctx, userId: string, header: string | undefined, method: string, path: string, handle: () => Promise<unknown>): Promise<unknown> {
  if (header === undefined) return handle();
  if (!validKey(header)) throw new HttpError(400, "bad Idempotency-Key");
  const hit = recall(ctx, userId, header, method, path);
  if (hit) return new Reply(hit.status, hit.body);
  try {
    const result = await handle();
    const reply = result instanceof Reply ? result : new Reply(200, result);
    if (!reply.bytes) remember(ctx, userId, header, method, path, reply.status, reply.body);
    return result;
  } catch (error) {
    if (error instanceof HttpError && error.status < 500 && error.status !== 429) {
      remember(ctx, userId, header, method, path, error.status, { error: error.message });
    }
    throw error;
  }
}
