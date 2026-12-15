import { HttpError } from "../types.js";

/** The 12 Eurobox formats as `LxWxH` in cm: three footprints times four heights. */
export const BOX_SIZES = [60, 40, 30].flatMap((length, i) =>
  [12, 17, 22, 32].map((height) => `${length}x${[40, 30, 20][i]}x${height}`),
);

/** The size a box has when none is stored. It draws like the original crate. */
export const DEFAULT_SIZE = "60x40x22";

/** The size in a request body: one of the 12 ids, else a 400. */
export function sizeValue(value: unknown): string {
  if (typeof value !== "string" || !BOX_SIZES.includes(value)) throw new HttpError(400, `size must be one of ${BOX_SIZES.join(", ")}`);
  return value;
}

/** The size a stored row shows: null (never chosen) reads as the default. */
export function sizeOf(stored: string | null | undefined): string {
  return stored && BOX_SIZES.includes(stored) ? stored : DEFAULT_SIZE;
}
