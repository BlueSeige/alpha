import type { TradeDirection } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";

export type SignalPlanCard = { id: string; name: string; description: string; priceUsd: string; durationDays: number; strength: number };
export type ActiveSignal = { pct: number; planName: string; planId: string; endsAt: Date };
export type PurchaseRow = { id: string; reference: string; planName: string; priceUsd: string; strength: number; startsAt: Date; endsAt: Date; createdAt: Date };
export type IdeaRow = {
  id: string;
  planId: string;
  planName: string;
  symbol: string;
  name: string;
  direction: TradeDirection;
  leverage: number;
  durationSeconds: number;
  takeProfit: string | null;
  stopLoss: string | null;
  note: string;
  publishedAt: Date;
  expiresAt: Date;
};

export async function listSignalPlans(db: Db): Promise<SignalPlanCard[]> {
  const rows = await db.signalPlan.findMany({ where: { enabled: true }, orderBy: [{ sortOrder: "asc" }, { priceUsd: "asc" }, { id: "asc" }] });
  return rows.map((p) => ({ id: p.id, name: p.name, description: p.description, priceUsd: p.priceUsd.toFixed(), durationDays: p.durationDays, strength: p.strength }));
}

/** The newest purchase on this account that is running now. */
export async function activeSignal(db: Db, accountId: string, now: Date): Promise<ActiveSignal | null> {
  const row = await db.signalPurchase.findFirst({
    where: { accountId, startsAt: { lte: now }, endsAt: { gt: now } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { plan: { select: { name: true } } },
  });
  return row ? { pct: row.strength, planName: row.plan.name, planId: row.planId, endsAt: row.endsAt } : null;
}

export async function listMyPurchases(db: Db, userId: string, mode: AccountMode, limit = 50): Promise<PurchaseRow[]> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const rows = await db.signalPurchase.findMany({
    where: { userId, accountId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit, include: { plan: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id, reference: r.reference, planName: r.plan.name, priceUsd: r.priceUsd.toFixed(), strength: r.strength,
    startsAt: r.startsAt, endsAt: r.endsAt, createdAt: r.createdAt,
  }));
}

/** ACTIVE, unexpired ideas of the plans this account currently has a running purchase of. */
export async function listIdeasForBuyer(db: Db, accountId: string, now: Date): Promise<IdeaRow[]> {
  const running = await db.signalPurchase.findMany({ where: { accountId, startsAt: { lte: now }, endsAt: { gt: now } }, select: { planId: true } });
  const planIds = [...new Set(running.map((r) => r.planId))];
  if (planIds.length === 0) return [];
  const rows = await db.tradeIdea.findMany({
    where: { planId: { in: planIds }, status: "ACTIVE", expiresAt: { gt: now } },
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: 50,
    include: { plan: { select: { name: true } }, instrument: { select: { symbol: true, name: true } } },
  });
  return rows.map((i) => ({
    id: i.id, planId: i.planId, planName: i.plan.name, symbol: i.instrument.symbol, name: i.instrument.name, direction: i.direction,
    leverage: i.leverage, durationSeconds: i.durationSeconds, takeProfit: i.takeProfit?.toFixed() ?? null, stopLoss: i.stopLoss?.toFixed() ?? null,
    note: i.note, publishedAt: i.publishedAt, expiresAt: i.expiresAt,
  }));
}
