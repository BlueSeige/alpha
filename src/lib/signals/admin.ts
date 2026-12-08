import type { PrismaClient } from "@/generated/prisma/client";
import type { TradeDirection } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { dec, requirePositive } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { parseDirection, parseDuration, parseLeverage, parseTarget } from "@/lib/trades/math";

const TX = { maxWait: 10_000, timeout: 20_000 };
export const SIGNAL_LIMITS = { nameMax: 40, descriptionMax: 300, noteMax: 500, durationMaxDays: 365, activeHoursMax: 168, priceMaxUsd: "1000000" } as const;

export type SignalPlanAdminRow = {
  id: string; name: string; description: string; priceUsd: string; durationDays: number; strength: number; enabled: boolean; purchases: number;
};
export type IdeaAdminRow = {
  id: string; planName: string; symbol: string; direction: TradeDirection; leverage: number; durationSeconds: number;
  takeProfit: string | null; stopLoss: string | null; note: string; status: "ACTIVE" | "CLOSED"; publishedAt: Date; expiresAt: Date; closedAt: Date | null;
};

export async function listSignalPlansAdmin(db: PrismaClient, actorId: string) {
  await assertAdmin(db, actorId);
  const [plans, ideas, instruments] = await Promise.all([
    db.signalPlan.findMany({ orderBy: [{ sortOrder: "asc" }, { priceUsd: "asc" }, { id: "asc" }], include: { _count: { select: { purchases: true } } } }),
    db.tradeIdea.findMany({
      orderBy: [{ status: "asc" }, { publishedAt: "desc" }], take: 40,
      include: { plan: { select: { name: true } }, instrument: { select: { symbol: true } } },
    }),
    db.instrument.findMany({
      where: { enabled: true, tradable: true, feedSymbol: { not: null }, category: { not: "STOCK" } },
      orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }], select: { symbol: true, name: true },
    }),
  ]);
  return {
    plans: plans.map<SignalPlanAdminRow>((p) => ({
      id: p.id, name: p.name, description: p.description, priceUsd: p.priceUsd.toFixed(), durationDays: p.durationDays,
      strength: p.strength, enabled: p.enabled, purchases: p._count.purchases,
    })),
    ideas: ideas.map<IdeaAdminRow>((i) => ({
      id: i.id, planName: i.plan.name, symbol: i.instrument.symbol, direction: i.direction, leverage: i.leverage, durationSeconds: i.durationSeconds,
      takeProfit: i.takeProfit?.toFixed() ?? null, stopLoss: i.stopLoss?.toFixed() ?? null, note: i.note, status: i.status,
      publishedAt: i.publishedAt, expiresAt: i.expiresAt, closedAt: i.closedAt,
    })),
    instruments,
  };
}

export type SaveSignalPlanInput = {
  actorId: string; id?: string; name: string; description: string; priceUsd: string; durationDays: string; strength: string; enabled: boolean;
};

/** Creates or edits a plan. Strength (0-100) is entered by the administrator and shown to users as a platform statistic. */
export async function saveSignalPlan(db: PrismaClient, input: SaveSignalPlanInput): Promise<{ id: string }> {
  await assertAdmin(db, input.actorId);
  const name = input.name.trim();
  if (!name) throw new ValidationError("A name is required");
  if (name.length > SIGNAL_LIMITS.nameMax) throw new ValidationError(`The name is too long (maximum ${SIGNAL_LIMITS.nameMax} characters)`);
  const description = input.description.trim();
  if (description.length > SIGNAL_LIMITS.descriptionMax) throw new ValidationError(`The description is too long (maximum ${SIGNAL_LIMITS.descriptionMax} characters)`);
  const usd = await getAsset(db, "USD");
  const price = requirePositive(input.priceUsd.trim());
  if (price.decimalPlaces() > usd.scale) throw new ValidationError(`The price has too many decimal places (maximum ${usd.scale})`);
  if (price.gt(SIGNAL_LIMITS.priceMaxUsd)) throw new ValidationError("The price is too high (maximum $1,000,000)");
  if (!/^\d{1,3}$/.test(input.durationDays.trim())) throw new ValidationError("The length must be a whole number of days");
  const durationDays = Number(input.durationDays.trim());
  if (durationDays < 1 || durationDays > SIGNAL_LIMITS.durationMaxDays) throw new ValidationError(`The length must be from 1 to ${SIGNAL_LIMITS.durationMaxDays} days`);
  if (!/^\d{1,3}$/.test(input.strength.trim()) || Number(input.strength.trim()) > 100) throw new ValidationError("The strength must be a whole number from 0 to 100");
  const strength = Number(input.strength.trim());

  return db.$transaction(async (tx) => {
    const data = { name, description, priceUsd: price, durationDays, strength, enabled: input.enabled };
    let id = input.id;
    let before: unknown = null;
    if (id) {
      const existing = await tx.signalPlan.findUnique({ where: { id } });
      if (!existing) throw new NotFoundError("Unknown signal plan");
      before = { name: existing.name, priceUsd: existing.priceUsd.toFixed(), durationDays: existing.durationDays, strength: existing.strength, enabled: existing.enabled };
      await tx.signalPlan.update({ where: { id }, data });
    } else {
      id = (await tx.signalPlan.create({ data })).id;
    }
    await writeAudit(tx, {
      actorId: input.actorId, action: "signal_plan.save", targetType: "SignalPlan", targetId: id,
      meta: { created: !input.id, from: before as never, to: { name, priceUsd: price.toFixed(), durationDays, strength, enabled: input.enabled } },
    });
    return { id };
  }, TX);
}

export type PublishIdeaInput = {
  actorId: string; planId: string; symbol: string; direction: string; leverage: string; durationSeconds: string;
  takeProfit?: string; stopLoss?: string; note: string; activeHours: string; now?: Date;
};

/** Publishes a trade idea to the buyers of a plan. Price relations to the entry are checked when a buyer trades it. */
export async function publishIdea(db: PrismaClient, input: PublishIdeaInput): Promise<{ id: string }> {
  await assertAdmin(db, input.actorId);
  const direction = parseDirection(input.direction);
  const leverage = parseLeverage(input.leverage.trim());
  const durationSeconds = parseDuration(input.durationSeconds.trim());
  const takeProfit = parseTarget(input.takeProfit, "take-profit");
  const stopLoss = parseTarget(input.stopLoss, "stop-loss");
  if (takeProfit && stopLoss) {
    const ok = direction === "BUY" ? dec(takeProfit).gt(stopLoss) : dec(takeProfit).lt(stopLoss);
    if (!ok) throw new ValidationError(direction === "BUY" ? "For a Buy the take-profit must be above the stop-loss" : "For a Sell the take-profit must be below the stop-loss");
  }
  const note = input.note.trim();
  if (note.length > SIGNAL_LIMITS.noteMax) throw new ValidationError(`The note is too long (maximum ${SIGNAL_LIMITS.noteMax} characters)`);
  if (!/^\d{1,3}$/.test(input.activeHours.trim()) || Number(input.activeHours.trim()) < 1 || Number(input.activeHours.trim()) > SIGNAL_LIMITS.activeHoursMax) {
    throw new ValidationError(`Active hours must be a whole number from 1 to ${SIGNAL_LIMITS.activeHoursMax}`);
  }
  const activeHours = Number(input.activeHours.trim());
  const now = input.now ?? new Date();

  return db.$transaction(async (tx) => {
    const plan = await tx.signalPlan.findUnique({ where: { id: input.planId } });
    if (!plan) throw new NotFoundError("Unknown signal plan");
    const instrument = await tx.instrument.findUnique({ where: { symbol: input.symbol.trim().toUpperCase() } });
    if (!instrument || !instrument.enabled || !instrument.tradable || !instrument.feedSymbol || instrument.category === "STOCK") {
      throw new ValidationError("Choose a tradable instrument");
    }
    const row = await tx.tradeIdea.create({
      data: {
        planId: plan.id, instrumentId: instrument.id, direction, leverage, durationSeconds, takeProfit, stopLoss, note,
        publishedBy: input.actorId, publishedAt: now, expiresAt: new Date(now.getTime() + activeHours * 3_600_000),
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId, action: "trade_idea.publish", targetType: "TradeIdea", targetId: row.id,
      meta: { plan: plan.name, symbol: instrument.symbol, direction, leverage, durationSeconds, takeProfit: takeProfit?.toFixed() ?? null, stopLoss: stopLoss?.toFixed() ?? null, activeHours },
    });
    return { id: row.id };
  }, TX);
}

/** Atomic claim: only an ACTIVE idea closes, so of two simultaneous closes one wins. */
export async function closeIdea(db: PrismaClient, input: { actorId: string; ideaId: string; now?: Date }): Promise<void> {
  await assertAdmin(db, input.actorId);
  await db.$transaction(async (tx) => {
    const idea = await tx.tradeIdea.findUnique({ where: { id: input.ideaId }, select: { id: true } });
    if (!idea) throw new NotFoundError("Unknown trade idea");
    const claimed = await tx.tradeIdea.updateMany({ where: { id: idea.id, status: "ACTIVE" }, data: { status: "CLOSED", closedAt: input.now ?? new Date() } });
    if (claimed.count === 0) throw new ValidationError("This trade idea is already closed");
    await writeAudit(tx, { actorId: input.actorId, action: "trade_idea.close", targetType: "TradeIdea", targetId: idea.id });
  }, TX);
}

