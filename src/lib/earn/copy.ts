import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ensureTradingAccounts } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { POSITION_CLOSED } from "@/lib/earn/labels";
import { toPositionRow, type PositionRow } from "@/lib/earn/queries";
import { copyPayout } from "@/lib/earn/rules";
import { closeInTx } from "@/lib/earn/settle";
import { dec, ZERO, type Amount } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { requireReason } from "@/lib/ledger/admin";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";

const TX = { maxWait: 10_000, timeout: 20_000 };
const RESULTS_SHOWN = 100;

/** A result is a percent of the principal, with at most 4 decimals: above -100 (a total loss is -100 or less, never entered) and at most 100. */
function parsePercent(raw: string): Prisma.Decimal {
  const value = raw.trim();
  if (!/^-?\d{1,3}(\.\d{1,4})?$/.test(value)) throw new ValidationError("The result must be a percent with at most 4 decimal places");
  const percent = dec(value);
  if (percent.isZero()) throw new ValidationError("The result cannot be zero");
  if (percent.lte(-100) || percent.gt(100)) throw new ValidationError("The result must be above -100 and at most 100");
  return percent;
}

/**
 * Enters one result for an expert (shown as the expert's "Trades"). Results are append-only. A result only counts for positions that
 * started before it was entered. Admin only; the figures are entered by hand for demonstration.
 */
export async function recordCopyResult(db: PrismaClient, input: { actorId: string; productId: string; percent: string; reason: string }): Promise<{ id: string }> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  const percent = parsePercent(input.percent);
  return db.$transaction(async (tx) => {
    const product = await tx.earnProduct.findUnique({ where: { id: input.productId }, select: { id: true, kind: true, name: true } });
    if (!product) throw new NotFoundError("Unknown expert");
    if (product.kind !== "COPY") throw new ValidationError("Results apply to copy-trading experts only");
    const row = await tx.copyResult.create({ data: { productId: product.id, percent, reason, actorId: input.actorId } });
    await writeAudit(tx, {
      actorId: input.actorId, action: "copy.result", targetType: "EarnProduct", targetId: product.id,
      meta: { resultId: row.id, expert: product.name, percent: percent.toFixed(), reason },
    });
    return { id: row.id };
  }, TX);
}

export type CopyResultRow = { id: string; percent: string; reason: string; createdAt: Date };

/** The expert's results, newest first. */
export async function listCopyResults(db: Db, productId: string, take: number = RESULTS_SHOWN): Promise<CopyResultRow[]> {
  const rows = await db.copyResult.findMany({ where: { productId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: Math.min(take, 500) });
  return rows.map((row) => ({ id: row.id, percent: row.percent.toFixed(), reason: row.reason, createdAt: row.createdAt }));
}

/** The latest `perExpert` results of several experts at once (one query), newest first. */
export async function listResultsByExpert(db: Db, productIds: string[], perExpert = 20): Promise<Map<string, CopyResultRow[]>> {
  const by = new Map<string, CopyResultRow[]>(productIds.map((id) => [id, []]));
  if (productIds.length === 0) return by;
  const rows = await db.copyResult.findMany({ where: { productId: { in: productIds } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 500 });
  for (const row of rows) {
    const list = by.get(row.productId);
    if (list && list.length < perExpert) list.push({ id: row.id, percent: row.percent.toFixed(), reason: row.reason, createdAt: row.createdAt });
  }
  return by;
}

type Running = { productId: string; principal: Amount; startedAt: Date; profitSharePct: Amount | null };
export type RunningResult = { percentSum: string; result: string; share: string; payout: string; count: number };

const toRunning = (percents: Amount[], position: Running): RunningResult => {
  const { result, share, payout } = copyPayout(position.principal, percents, position.profitSharePct ?? ZERO);
  const sum = percents.reduce<Prisma.Decimal>((total, percent) => total.plus(dec(percent)), ZERO);
  return { percentSum: sum.toFixed(), result: result.toFixed(), share: share.toFixed(), payout: payout.toFixed(), count: percents.length };
};

/** What a stop would pay now. Only results entered after the position started count. Display and stop use the same rule. */
export async function runningResult(db: Db, position: Running): Promise<RunningResult> {
  const rows = await db.copyResult.findMany({ where: { productId: position.productId, createdAt: { gt: position.startedAt } }, select: { percent: true } });
  return toRunning(rows.map((row) => row.percent), position);
}

/**
 * Stops copying: pays principal + result - the platform's share of any profit (see copyPayout) and closes the position through one
 * atomic claim, so a double click or a retry closes it once. Stopping is the user's own money and is never refused for the plan, the
 * mode or a restriction. The share and the result are worked out in the same transaction as the posting.
 */
export async function stopCopy(db: PrismaClient, input: { userId: string; positionId: string; now?: Date }): Promise<{ payout: string; result: string }> {
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const position = await tx.earnPosition.findUnique({ where: { id: input.positionId }, include: { asset: true, product: true } });
    if (!position || position.userId !== input.userId || position.kind !== "COPY") throw new NotFoundError("Unknown position");
    if (position.status !== "ACTIVE") throw new ValidationError(POSITION_CLOSED);
    const running = await runningResult(tx, position);
    const payout = dec(running.payout);
    await closeInTx(tx, position, {
      payout, pnl: payout.minus(position.principal), closedBy: null, actorId: input.userId, reason: `Stopped copying ${position.product.name}`, at: now,
    });
    await writeAudit(tx, {
      actorId: input.userId, action: "earn.copy_stop", targetType: "EarnPosition", targetId: position.id, userId: input.userId,
      meta: {
        reference: position.reference, expert: position.product.name, principal: dec(position.principal).toFixed(), percentSum: running.percentSum,
        result: running.result, share: running.share, payout: running.payout, results: running.count,
      },
    });
    return { payout: running.payout, result: running.result };
  }, TX);
}

export type CopyingRow = PositionRow & { expertName: string; handle: string; profitSharePct: string | null; running: RunningResult | null };

/** The user's copies on the active account (newest first), each active one with what stopping now would pay. */
export async function listCopyPositions(db: Db, userId: string, mode: AccountMode, now: Date = new Date()): Promise<CopyingRow[]> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const rows = await db.earnPosition.findMany({
    where: { accountId, kind: "COPY" },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    take: 200,
    include: { asset: true, product: true },
  });
  const active = rows.filter((row) => row.status === "ACTIVE");
  const since = active.reduce<Date | null>((min, row) => (min === null || row.startedAt < min ? row.startedAt : min), null);
  const results = since
    ? await db.copyResult.findMany({ where: { productId: { in: [...new Set(active.map((row) => row.productId))] }, createdAt: { gt: since } }, select: { productId: true, percent: true, createdAt: true } })
    : [];
  return rows.map((row) => {
    const handle = (row.product.profile as { handle?: unknown } | null)?.handle;
    return {
      ...toPositionRow(row, now),
      expertName: row.product.name,
      handle: typeof handle === "string" ? handle : "",
      profitSharePct: row.profitSharePct?.toFixed() ?? null,
      running:
        row.status === "ACTIVE"
          ? toRunning(results.filter((r) => r.productId === row.productId && r.createdAt > row.startedAt).map((r) => r.percent), row)
          : null,
    };
  });
}
