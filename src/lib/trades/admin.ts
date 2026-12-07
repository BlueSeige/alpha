import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AccountMode, TradeCloseReason } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { requireReason } from "@/lib/ledger/admin";
import { dec } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { isUsable, refreshQuotes } from "@/lib/markets/prices";
import type { PriceFeed } from "@/lib/markets/types";
import { assertSimulation, isSimulation } from "@/lib/simulation";
import { ALREADY_CLOSED, RESULT_DEMO_ONLY } from "@/lib/trades/labels";
import { computePnl, parsePrice, parseResult } from "@/lib/trades/math";
import { closeAtLive, closeInTx, type LiveFallback } from "@/lib/trades/settle";

const TX = { maxWait: 10_000, timeout: 20_000 };
const FALLBACK_NOTE: Record<LiveFallback, string> = {
  permanent: "because the expiry price was unavailable",
  "feed-outage-after-24h": "because the expiry price could not be read for more than 24 hours",
};

/** A signed amount for messages: +5, -10, 0. */
export function signedUsd(value: Prisma.Decimal | string): string {
  const amount = dec(value);
  return amount.gt(0) ? `+${amount.toFixed()}` : amount.toFixed();
}

/**
 * Any account, demo or real. Runs the same system check and atomic claim as every other close. An expired trade whose expiry
 * price is permanently missing, or could not be read for 24 hours, is closed at the live price instead, and the audit and the notification say so.
 */
export async function closeTradeAtLivePrice(
  db: PrismaClient,
  feed: PriceFeed,
  input: { actorId: string; tradeId: string; now?: Date },
): Promise<{ reference: string }> {
  await assertAdmin(db, input.actorId);
  const trade = await db.trade.findUnique({ where: { id: input.tradeId }, include: { instrument: true } });
  if (!trade) throw new NotFoundError("Unknown trade");
  const closed = await closeAtLive(db, feed, trade, {
    reason: "ADMIN_LIVE",
    actorId: input.actorId,
    now: input.now ?? new Date(),
    after: async (tx, row, info) => {
      const pnl = signedUsd(row.pnl ?? "0");
      const why = info.fallback ? ` ${FALLBACK_NOTE[info.fallback]}` : "";
      await tx.notification.create({
        data: {
          userId: row.userId, createdBy: input.actorId, popup: false, title: "Your trade was closed",
          body: `An administrator closed your trade ${row.reference} at ${isSimulation() ? "the current simulated price" : "the live price"} of ${row.exitPrice?.toFixed()} USD${why}. Result: ${pnl} USD.`,
        },
      });
      await writeAudit(tx, {
        actorId: input.actorId, action: "trade.close_live", targetType: "Trade", targetId: row.id, userId: row.userId,
        meta: {
          reference: row.reference, exitPrice: row.exitPrice?.toFixed() ?? null, pnl: row.pnl?.toFixed() ?? null,
          ...(info.fallback ? { expiryPriceUnavailable: info.fallback, reason: `Closed at the live price ${FALLBACK_NOTE[info.fallback]}` } : {}),
        },
      });
    },
  });
  return { reference: closed.reference };
}

/**
 * Closes a trade with a P&L the admin enters. Refused on a REAL account, in the domain code, whatever the form says, unless
 * Simulation mode is on (the standing ruling against fabricated results on real accounts applies while it is off). The user
 * sees the result marked as simulated.
 */
export async function closeTradeWithResult(
  db: PrismaClient,
  input: { actorId: string; tradeId: string; pnl: string; reason: string; now?: Date },
): Promise<{ reference: string }> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const trade = await tx.trade.findUnique({ where: { id: input.tradeId }, include: { account: true } });
    if (!trade) throw new NotFoundError("Unknown trade");
    if (trade.account.mode !== "DEMO" && !isSimulation()) throw new ValidationError(RESULT_DEMO_ONLY);
    if (trade.status !== "OPEN") throw new ValidationError(ALREADY_CLOSED);
    const pnl = parseResult(input.pnl, trade.stake, trade.leverage);
    const closed = await closeInTx(tx, trade, {
      reason: "ADMIN_RESULT", exitPrice: null, pnl, at: input.now ?? new Date(), closedBy: input.actorId, actorId: input.actorId, simulated: true,
    });
    await tx.notification.create({
      data: {
        userId: trade.userId, createdBy: input.actorId, popup: false, title: "Your trade was closed with a simulated result",
        body: `Trade ${trade.reference} on your ${trade.account.mode === "DEMO" ? "demo" : "real"} account was closed by an administrator with a simulated result of ${signedUsd(pnl)} USD.`,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId, action: "trade.close_result", targetType: "Trade", targetId: trade.id, userId: trade.userId,
      meta: { reference: trade.reference, pnl: pnl.toFixed(), reason, mode: trade.account.mode, simulation: isSimulation() },
    });
    return { reference: closed.reference };
  }, TX);
}

/**
 * Simulation mode only, any account, any open trade (an expired one too): closes the trade at a price the admin enters. The
 * instrument's own price is not changed, and the entered price is used as given even beyond the trade's take-profit or stop-loss.
 * A P&L above stake x leverage is refused as a typo. The user sees the result marked as simulated.
 */
export async function closeTradeAtPrice(
  db: PrismaClient,
  input: { actorId: string; tradeId: string; price: string; reason: string; now?: Date },
): Promise<{ reference: string; pnl: string }> {
  await assertAdmin(db, input.actorId);
  assertSimulation();
  const reason = requireReason(input.reason);
  const price = parsePrice(input.price);
  return db.$transaction(async (tx) => {
    const trade = await tx.trade.findUnique({ where: { id: input.tradeId }, include: { account: true } });
    if (!trade) throw new NotFoundError("Unknown trade");
    if (trade.status !== "OPEN") throw new ValidationError(ALREADY_CLOSED);
    const pnl = computePnl({ stake: trade.stake, leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice, exit: price });
    const ceiling = dec(trade.stake).times(trade.leverage);
    if (pnl.gt(ceiling)) throw new ValidationError(`A result cannot be more than the stake times the leverage (${ceiling.toFixed()} USD)`);
    const closed = await closeInTx(tx, trade, {
      reason: "ADMIN_PRICE", exitPrice: price, pnl, at: input.now ?? new Date(), closedBy: input.actorId, actorId: input.actorId, simulated: true,
    });
    const mode = trade.account.mode === "DEMO" ? "demo" : "real";
    await tx.notification.create({
      data: {
        userId: trade.userId, createdBy: input.actorId, popup: false, title: "Your trade was closed with a simulated result",
        body: `Trade ${trade.reference} on your ${mode} account was closed by an administrator at a simulated price of ${price.toFixed()} USD. Result: ${signedUsd(pnl)} USD.`,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId, action: "trade.close_price", targetType: "Trade", targetId: trade.id, userId: trade.userId,
      meta: { reference: trade.reference, exitPrice: price.toFixed(), pnl: pnl.toFixed(), reason, mode: trade.account.mode, simulation: true },
    });
    return { reference: closed.reference, pnl: pnl.toFixed() };
  }, TX);
}

export type QueueTrade = {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userEmail: string;
  mode: AccountMode;
  symbol: string;
  direction: "BUY" | "SELL";
  stake: string;
  leverage: number;
  durationSeconds: number;
  entryPrice: string;
  openedAt: Date;
  expiresAt: Date;
  status: "OPEN" | "CLOSED";
  closeReason: TradeCloseReason | null;
  exitPrice: string | null;
  pnl: string | null;
  closedAt: Date | null;
  simulated: boolean;
  livePnl: string | null;
};

const include = {
  user: { select: { id: true, name: true, email: true } },
  account: { select: { mode: true } },
  instrument: { select: { symbol: true, price: true, priceUpdatedAt: true } },
} satisfies Prisma.TradeInclude;

function toRow(row: Prisma.TradeGetPayload<{ include: typeof include }>, now: Date): QueueTrade {
  const price = row.instrument.price;
  const live = row.status === "OPEN" && price && isUsable(row.instrument.priceUpdatedAt, now)
    ? computePnl({ stake: row.stake, leverage: row.leverage, direction: row.direction, entry: row.entryPrice, exit: price }).toFixed()
    : null;
  return {
    id: row.id, reference: row.reference, userId: row.user.id, userName: row.user.name, userEmail: row.user.email, mode: row.account.mode,
    symbol: row.instrument.symbol, direction: row.direction, stake: row.stake.toFixed(), leverage: row.leverage, durationSeconds: row.durationSeconds,
    entryPrice: row.entryPrice.toFixed(), openedAt: row.openedAt, expiresAt: row.expiresAt, status: row.status, closeReason: row.closeReason,
    exitPrice: row.exitPrice?.toFixed() ?? null, pnl: row.pnl?.toFixed() ?? null, closedAt: row.closedAt, simulated: row.simulated, livePnl: live,
  };
}

/** Open trades (soonest expiry first), then the 50 most recently closed. */
export async function listTradeQueue(db: PrismaClient, actorId: string, now: Date = new Date()): Promise<{ open: QueueTrade[]; closed: QueueTrade[] }> {
  await assertAdmin(db, actorId);
  const [open, closed] = await Promise.all([
    db.trade.findMany({ where: { status: "OPEN" }, include, orderBy: [{ expiresAt: "asc" }, { id: "asc" }], take: 200 }),
    db.trade.findMany({ where: { status: "CLOSED" }, include, orderBy: [{ closedAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);
  return { open: open.map((row) => toRow(row, now)), closed: closed.map((row) => toRow(row, now)) };
}

export async function openTradeCount(db: PrismaClient, actorId: string): Promise<number> {
  await assertAdmin(db, actorId);
  return db.trade.count({ where: { status: "OPEN" } });
}

/** For the admin page: fresh prices first, so live P&L is current. Never throws. */
export async function refreshForQueue(db: PrismaClient, feed: PriceFeed): Promise<void> {
  try {
    await refreshQuotes(db, feed);
  } catch (error) {
    console.error("[trades] price refresh for the queue failed", error);
  }
}
