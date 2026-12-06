import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/ledger/types";

export type Difference = { assetId: string; bucket: string; ledger: string; cached: string };

/** Recomputes balances from the ledger and reports every difference from the Balance cache. Empty means consistent. */
export async function reconcile(db: Db, accountId: string): Promise<Difference[]> {
  const rows = await db.$queryRaw<Difference[]>`
    WITH l AS (
      SELECT "assetId", "bucket", SUM("amount") AS amount
      FROM "LedgerEntry" WHERE "accountId" = ${accountId} GROUP BY "assetId", "bucket"
    ), b AS (
      SELECT "assetId", "bucket", "amount" FROM "Balance" WHERE "accountId" = ${accountId}
    )
    SELECT COALESCE(l."assetId", b."assetId") AS "assetId",
           COALESCE(l."bucket", b."bucket")::text AS bucket,
           COALESCE(l.amount, 0)::text AS ledger,
           COALESCE(b.amount, 0)::text AS cached
    FROM l FULL OUTER JOIN b ON l."assetId" = b."assetId" AND l."bucket" = b."bucket"
    WHERE COALESCE(l.amount, 0) <> COALESCE(b.amount, 0)`;
  // numeric::text keeps trailing zeros; normalise so callers can compare plain values.
  return rows.map((row) => ({
    ...row,
    ledger: new Prisma.Decimal(row.ledger).toFixed(),
    cached: new Prisma.Decimal(row.cached).toFixed(),
  }));
}
