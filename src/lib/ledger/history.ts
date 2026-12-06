import type { Asset, LedgerEntry } from "@/generated/prisma/client";
import type { LedgerEntryType } from "@/generated/prisma/enums";
import type { Db } from "@/lib/ledger/types";

export type EntryWithAsset = LedgerEntry & { asset: Asset };

export async function listEntries(
  db: Db,
  accountId: string,
  options: { limit?: number; cursor?: string; types?: LedgerEntryType[] } = {},
): Promise<{ entries: EntryWithAsset[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const rows = await db.ledgerEntry.findMany({
    where: { accountId, ...(options.types ? { type: { in: options.types } } : {}) },
    include: { asset: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 0 } : {}),
  });
  const hasMore = rows.length > limit;
  const entries = hasMore ? rows.slice(0, limit) : rows;
  return { entries, nextCursor: hasMore ? rows[limit].id : null };
}
