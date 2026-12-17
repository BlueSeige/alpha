import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AccountMode, AssetKind, Bucket, LedgerEntryType } from "@/generated/prisma/enums";
import { ensureTradingAccounts, getAccountId } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { loadUser } from "@/lib/admin/guard";
import { sendNotification } from "@/lib/admin/notify";
import { adminCredit, adminDebit, adminSet, requireReason, resetDemoAccount } from "@/lib/ledger/admin";
import { getBalances } from "@/lib/ledger/balances";
import { dec, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { listEntries } from "@/lib/ledger/history";
import { assertReplayMatches, loadGroupByKey, post, runInTx, runPosting, type PostResult } from "@/lib/ledger/post";
import { ACCOUNT_MODES } from "@/lib/mode";

const TX = { maxWait: 10_000, timeout: 20_000 };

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

/** Records a deposit the admin types in, on the user's live account. No payment is processed; the user is notified. */
export async function addDeposit(
  db: PrismaClient,
  input: { actorId: string; userId: string; amount: string; reason?: string; idempotencyKey?: string | null },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const reason = input.reason?.trim() ? requireReason(input.reason) : "Deposit recorded by an administrator";
  const amount = requirePositive(input.amount);
  await loadUser(db, input.userId);
  const accountId = (await ensureTradingAccounts(db, input.userId)).REAL;
  const result = await runPosting(
    db,
    {
      legs: [{ accountId, symbol: "USD", bucket: "AVAILABLE", amount }],
      type: "DEPOSIT",
      actorId: input.actorId,
      reason,
      idempotencyKey: input.idempotencyKey,
    },
    (tx) =>
      writeAudit(tx, {
        actorId: input.actorId,
        action: "deposit.admin_added",
        targetType: "TradingAccount",
        targetId: accountId,
        userId: input.userId,
        meta: { amount: amount.toFixed(), reason },
      }),
  );
  if (!result.replayed) {
    // The deposit is committed; a failed notice must not undo it.
    await sendNotification(db, {
      actorId: input.actorId,
      userId: input.userId,
      title: "Deposit received",
      body: `A deposit of ${amount.toFixed()} USD was recorded on your live account.`,
      popup: false,
    }).catch((error) => console.error("[funding] could not notify about the recorded deposit", error));
  }
  return result;
}

/** Zeroes every available balance of both accounts. Locked funds of open trades are kept, so a reset never fights a running trade. */
export async function resetUserBalances(
  db: PrismaClient,
  input: { actorId: string; userId: string; reason?: string; idempotencyKey?: string | null },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const reason = input.reason?.trim() ? requireReason(input.reason) : "Balances reset by an administrator";
  await loadUser(db, input.userId);
  const ids = await ensureTradingAccounts(db, input.userId);
  return runInTx(
    db,
    input.idempotencyKey,
    async (tx) => {
      const existing = input.idempotencyKey ? await loadGroupByKey(tx, input.idempotencyKey) : null;
      if (existing) {
        await assertReplayMatches(tx, existing, {
          type: "ADMIN_ADJUSTMENT",
          legs: [{ accountId: ids.REAL }, { accountId: ids.DEMO }],
          exact: false,
        });
        return existing;
      }
      const rows = await tx.$queryRaw<{ accountId: string; symbol: string; amount: string }[]>`
        SELECT t."id" AS "accountId", a."symbol" AS symbol, b."amount"::text AS amount
        FROM "Balance" b
        JOIN "Asset" a ON a."id" = b."assetId"
        JOIN "TradingAccount" t ON t."id" = b."accountId"
        WHERE t."userId" = ${input.userId} AND b."bucket" = 'AVAILABLE'::"Bucket" AND b."amount" > 0
        ORDER BY t."mode", a."symbol"`;
      if (rows.length === 0) return { groupId: null, entries: [], replayed: false };
      const result = await post(tx, {
        legs: rows.map((row) => ({ accountId: row.accountId, symbol: row.symbol, bucket: "AVAILABLE" as const, amount: dec(row.amount).neg() })),
        type: "ADMIN_ADJUSTMENT",
        actorId: input.actorId,
        reason,
        idempotencyKey: input.idempotencyKey,
      });
      if (!result.replayed) {
        await writeAudit(tx, {
          actorId: input.actorId,
          action: "balances.reset",
          targetType: "User",
          targetId: input.userId,
          userId: input.userId,
          meta: { cleared: rows.map((row) => ({ symbol: row.symbol, amount: row.amount })), reason },
        });
      }
      return result;
    },
    { type: "ADMIN_ADJUSTMENT", legs: [{ accountId: ids.REAL }, { accountId: ids.DEMO }], exact: false },
  );
}

/** The fixed script behind generateHistory: a deposit, three trade results and a withdrawal, oldest first. */
const HISTORY_SCRIPT: { type: LedgerEntryType; amount: string; reason: string }[] = [
  { type: "DEPOSIT", amount: "5000", reason: "Initial deposit" },
  { type: "TRADE_CLOSE", amount: "1240", reason: "Trade result" },
  { type: "SWAP", amount: "-800", reason: "Asset swap" },
  { type: "TRADE_CLOSE", amount: "620", reason: "Trade result" },
  { type: "WITHDRAWAL", amount: "-1500", reason: "Withdrawal" },
  { type: "TRADE_CLOSE", amount: "-380", reason: "Trade result" },
];
const HISTORY_STEP_DAYS = 5;

/** Fills the live account with a plausible transaction history, backdated over the past month, so it does not look new. */
export async function generateHistory(
  db: PrismaClient,
  input: { actorId: string; userId: string; reason?: string; now?: Date; idempotencyKey?: string | null },
): Promise<{ entries: number }> {
  await assertAdmin(db, input.actorId);
  const reason = input.reason?.trim() ? requireReason(input.reason) : "History generated by an administrator";
  await loadUser(db, input.userId);
  const accountId = (await ensureTradingAccounts(db, input.userId)).REAL;
  const base = input.idempotencyKey ?? randomUUID();
  const at = (input.now ?? new Date()).getTime();
  return db.$transaction(async (tx) => {
    for (const [index, row] of HISTORY_SCRIPT.entries()) {
      const key = `${base}:history:${index}`;
      await post(tx, {
        legs: [{ accountId, symbol: "USD", bucket: "AVAILABLE", amount: dec(row.amount) }],
        type: row.type,
        actorId: input.actorId,
        reason: row.reason,
        idempotencyKey: key,
        createdAt: new Date(at - (HISTORY_SCRIPT.length - 1 - index) * HISTORY_STEP_DAYS * 86_400_000),
      });
    }
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "history.generated",
      targetType: "TradingAccount",
      targetId: accountId,
      userId: input.userId,
      meta: { entries: HISTORY_SCRIPT.length, reason },
    });
    return { entries: HISTORY_SCRIPT.length };
  }, TX);
}
