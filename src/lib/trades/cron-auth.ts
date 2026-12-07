import { timingSafeEqual } from "node:crypto";

export const MIN_SECRET_LENGTH = 16;

/**
 * Vercel's cron sends `Authorization: Bearer <CRON_SECRET>`. Fails closed: no secret configured, or one shorter than 16
 * characters, refuses every caller. The comparison takes the same time whatever the header holds.
 */
export function isCronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_SECRET_LENGTH || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
