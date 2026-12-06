import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AccountMode, AssetKind, Bucket, LedgerEntryType } from "@/generated/prisma/enums";
import { ensureTradingAccounts, getAccountId } from "@/lib/accounts";
import { loadUser } from "@/lib/admin/guard";
import { adminCredit, adminDebit, adminSet, resetDemoAccount } from "@/lib/ledger/admin";
import { getBalances } from "@/lib/ledger/balances";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { listEntries } from "@/lib/ledger/history";
import type { PostResult } from "@/lib/ledger/post";
import { ACCOUNT_MODES } from "@/lib/mode";

export type FundAction = "ADD" | "REMOVE" | "SET";
const ACTIONS: FundAction[] = ["ADD", "REMOVE", "SET"];

function checkMode(mode: string): AccountMode {
  if (!(ACCOUNT_MODES as readonly string[]).includes(mode)) throw new ValidationError("Choose the real or the demo account");
  return mode as AccountMode;
}

export async function fundUser(
  db: PrismaClient,
  input: {
    actorId: string; userId: string; mode: AccountMode; symbol: string; action: FundAction;
    amount: string; reason: string; idempotencyKey?: string | null;
  },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const mode = checkMode(input.mode);
  if (!ACTIONS.includes(input.action)) throw new ValidationError("Choose add, remove or set");
  await loadUser(db, input.userId);
  await ensureTradingAccounts(db, input.userId);
  const accountId = await getAccountId(db, input.userId, mode);
  const common = { actorId: input.actorId, accountId, symbol: input.symbol, reason: input.reason, idempotencyKey: input.idempotencyKey };
  if (input.action === "ADD") return adminCredit(db, { ...common, amount: input.amount });
  if (input.action === "REMOVE") return adminDebit(db, { ...common, amount: input.amount });
  return adminSet(db, { ...common, target: input.amount });
}

export async function resetDemo(
  db: PrismaClient,
  input: { actorId: string; userId: string; reason: string; idempotencyKey?: string | null },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  await loadUser(db, input.userId);
  await ensureTradingAccounts(db, input.userId);
  const accountId = await getAccountId(db, input.userId, "DEMO");
  return resetDemoAccount(db, { actorId: input.actorId, accountId, reason: input.reason, idempotencyKey: input.idempotencyKey });
}

export type HoldingView = { symbol: string; name: string; kind: AssetKind; available: string; locked: string; valueUsd: string };

export async function getUserFinancials(db: PrismaClient, actorId: string, userId: string) {
  await assertAdmin(db, actorId);
  await loadUser(db, userId);
  const ids = await ensureTradingAccounts(db, userId);
  const view = async (mode: AccountMode): Promise<HoldingView[]> =>
    (await getBalances(db, ids[mode])).map((h) => ({
      symbol: h.symbol, name: h.name, kind: h.kind,
      available: h.available.toFixed(), locked: h.locked.toFixed(), valueUsd: h.valueUsd.toFixed(),
    }));
  const [demo, real] = await Promise.all([view("DEMO"), view("REAL")]);
  const sums = await db.$queryRaw<{ type: string; total: string }[]>`
    SELECT "type"::text AS type, COALESCE(SUM(ABS("amount") * "usdPrice"), 0)::text AS total
    FROM "LedgerEntry"
    WHERE "accountId" = ${ids.REAL} AND "type" IN ('DEPOSIT', 'WITHDRAWAL')
    GROUP BY "type"`;
  const sum = (type: string) => new Prisma.Decimal(sums.find((r) => r.type === type)?.total ?? 0).toFixed();
  const totalValue = real.reduce((acc, h) => acc.plus(h.valueUsd), new Prisma.Decimal(0));
  return {
    real: { totalValueUsd: totalValue.toFixed(), deposits: sum("DEPOSIT"), withdrawals: sum("WITHDRAWAL") },
    holdings: { DEMO: demo, REAL: real } as Record<AccountMode, HoldingView[]>,
  };
}

export type HistoryRow = {
  id: string; createdAt: Date; type: LedgerEntryType; symbol: string; bucket: Bucket;
  amount: string; reason: string | null; actorId: string | null;
};

export async function listUserHistory(db: PrismaClient, actorId: string, userId: string, mode: AccountMode, cursor?: string) {
  await assertAdmin(db, actorId);
  checkMode(mode);
  await loadUser(db, userId);
  const ids = await ensureTradingAccounts(db, userId);
  const { entries, nextCursor } = await listEntries(db, ids[mode], { limit: 25, cursor });
  const rows: HistoryRow[] = entries.map((e) => ({
    id: e.id, createdAt: e.createdAt, type: e.type, symbol: e.asset.symbol, bucket: e.bucket,
    amount: e.amount.toFixed(), reason: e.reason, actorId: e.actorId,
  }));
  return { rows, nextCursor };
}
