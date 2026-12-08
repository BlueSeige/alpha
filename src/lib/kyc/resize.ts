// Browser-safe and pure: the sizing math behind the client-side photo downscale in the KYC form.
// The canvas work itself lives in src/components/settings/downscale-image.ts and is not unit tested (no canvas in node).

/** Long-side limit in pixels. A passport or ID stays readable at this size and a phone photo drops to a few hundred KB. */
export const MAX_EDGE = 1600;
export const JPEG_QUALITY = 0.82;

const DOWNSCALABLE = ["image/jpeg", "image/png", "image/webp"];

/** Only raster images are re-encoded. PDFs and anything unknown are sent as they are. */
export const isDownscalable = (type: string): boolean => DOWNSCALABLE.includes(type);

/** The target size that fits the long side within `max`, keeping the aspect ratio. Never enlarges. */
export function fitWithin(width: number, height: number, max: number = MAX_EDGE): { width: number; height: number; scaled: boolean } {
  const longSide = Math.max(width, height);
  if (longSide <= max) return { width, height, scaled: false };
  const ratio = max / longSide;
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), scaled: true };
}

/** The re-encoded file is a JPEG, so its name gets a .jpg extension. */
export const downscaledName = (name: string): string => `${name.replace(/\.[^./\\]+$/, "")}.jpg`;
