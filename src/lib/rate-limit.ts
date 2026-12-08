import { Prisma } from "@/generated/prisma/client";
import { LedgerError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

/** Shown to the user when they do too much too fast. A LedgerError, so a form displays it as it is. */
export class RateLimitError extends LedgerError {
  constructor(readonly retryAfterSeconds: number) {
    super("You are doing that too fast. Please wait a moment and try again.");
  }
}

/**
 * A fixed-window counter: counts one hit for `key` and refuses (RateLimitError) once the window already holds `max` hits.
 * One atomic upsert, so concurrent requests cannot both slip through. It FAILS OPEN: if the counter cannot be read or
 * written (database down, table missing), the request is allowed, because a broken limiter must never lock users out.
 */
export async function assertRateLimit(db: Db, key: string, max: number, windowSeconds: number): Promise<void> {
  let count: number;
  let windowStart: Date;
  try {
    // UTC on both sides: "windowStart" is a timestamp without time zone.
    const rows = await db.$queryRaw<{ count: number; windowStart: Date }[]>(Prisma.sql`
      INSERT INTO "ActionRateLimit" ("key", "windowStart", "count")
      VALUES (${key}, (now() AT TIME ZONE 'UTC'), 1)
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "ActionRateLimit"."windowStart" <= (now() AT TIME ZONE 'UTC') - make_interval(secs => ${windowSeconds}::double precision)
                       THEN 1 ELSE "ActionRateLimit"."count" + 1 END,
        "windowStart" = CASE WHEN "ActionRateLimit"."windowStart" <= (now() AT TIME ZONE 'UTC') - make_interval(secs => ${windowSeconds}::double precision)
                             THEN (now() AT TIME ZONE 'UTC') ELSE "ActionRateLimit"."windowStart" END
      RETURNING "count", "windowStart"`);
    if (!rows[0]) return;
    count = Number(rows[0].count);
    windowStart = new Date(rows[0].windowStart);
  } catch (error) {
    console.error("[rate-limit] counter unavailable, allowing the request", error);
    return;
  }
  if (count > max) {
    // windowStart is stored as UTC wall time; reading it back yields the same instant it was written as.
    const waitMs = windowStart.getTime() + windowSeconds * 1000 - Date.now();
    throw new RateLimitError(Math.min(windowSeconds, Math.max(1, Math.ceil(waitMs / 1000))));
  }
}
