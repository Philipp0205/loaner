import jpeg from "jpeg-js";

export const THUMB_LONG_SIDE = 480;
export const THUMB_QUALITY = 72;
const MAX_PIXELS = 40_000_000;

type Rgba = { width: number; height: number; data: Uint8Array };

/** Cheap resize: samples the source at the centre of each target pixel. */
function shrink(src: Rgba, width: number, height: number): Rgba {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(src.height - 1, Math.floor(((y + 0.5) * src.height) / height));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(src.width - 1, Math.floor(((x + 0.5) * src.width) / width));
      const from = (sy * src.width + sx) * 4;
      data.set(src.data.subarray(from, from + 4), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** Width and height of a JPEG from its start-of-frame marker, or null when none is found. */
function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
    i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
  }
  return null;
}

/**
 * A JPEG thumbnail (long side at most 480 px) of a JPEG photo, or null when the photo is not a JPEG,
 * is too big to decode safely, or cannot be decoded. Never throws.
 */
export function makeThumb(bytes: Uint8Array, type: string): Buffer | null {
  if (type !== "image/jpeg") return null;
  try {
    const size = jpegSize(bytes);
    if (!size || size.width * size.height > MAX_PIXELS) return null;
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 512 });
    const scale = Math.min(1, THUMB_LONG_SIDE / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const out = scale < 1 ? shrink(decoded, width, height) : decoded;
    return jpeg.encode(out, THUMB_QUALITY).data;
  } catch {
    return null;
  }
}
