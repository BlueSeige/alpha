import type { Instrument, Prisma, PrismaClient, Trade } from "@/generated/prisma/client";
import type { TradeCloseReason } from "@/generated/prisma/enums";
import { dec } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { post, type Leg } from "@/lib/ledger/post";
import { PriceUnavailableError } from "@/lib/markets/errors";
import { freshInstrumentPrice, instrumentCandles, refreshQuotes } from "@/lib/markets/prices";
import { FeedError, INTERVAL_MS, type Candle, type Interval, type PriceFeed } from "@/lib/markets/types";
import { firstTouch, priceAt, scanWindows } from "@/lib/trades/candles";
import { ALREADY_CLOSED, CLOSE_REASON_LABEL } from "@/lib/trades/labels";
import { computePnl } from "@/lib/trades/math";
import { resolveSimulatedClose } from "@/lib/trades/simulation";
import { isSimulation } from "@/lib/simulation";

type Tx = Prisma.TransactionClient;
export type TradeWithInstrument = Trade & { instrument: Instrument };

const TX = { maxWait: 10_000, timeout: 20_000 };
/** An expired trade is settled this long after its expiry, so the candle of the expiry second has been published. */
export const EXPIRY_GRACE_MS = 5_000;
/** The expiry price may come from a trade at most this long before the expiry moment (1-second candles), else at most EXPIRY_LOOKBACK_1M_MS. */
export const EXPIRY_LOOKBACK_1S_MS = 60_000;
export const EXPIRY_LOOKBACK_1M_MS = 3_600_000;
/** An admin may close an expired trade at the live price while the candle feed is failing only after it has been stuck this long. */
export const STUCK_TRADE_COOLOFF_MS = 24 * 60 * 60 * 1000;
/** Binance pages at most 5000 candles per call; stay well inside it so a window never makes the call throw. */
const MAX_WINDOW_CANDLES = 4_000;
const LAZY_INTERVAL_MS = 5_000;

export type CloseOutcome = {
  reason: TradeCloseReason;
  exitPrice: Prisma.Decimal | null;
  pnl: Prisma.Decimal;
  at: Date;
  /** Set for admin closes only. */
  closedBy: string | null;
  /** Who the ledger records as acting: the user, the admin, or null for the system. */
  actorId: string | null;
  /** True when the result was set by hand rather than read from the market. Defaults to false. */
  simulated?: boolean;
};

/**
 * The only code that closes a trade. The UPDATE matches an OPEN row only, so of any number of simultaneous closes exactly one
 * gets past it; the others throw and their whole transaction rolls back. The posting: LOCKED loses the stake and AVAILABLE gains
 * stake + P&L. A total loss posts no AVAILABLE leg (the ledger refuses a zero amount). A bonus an admin added to the trade stacks
 * on the outcome's P&L, so the saved P&L and the payout always include it.
 */
export async function closeInTx(tx: Tx, trade: Trade, outcome: CloseOutcome): Promise<Trade> {
  const pnl = outcome.pnl.plus(dec(trade.bonusPnl));
  const claimed = await tx.trade.updateMany({
    where: { id: trade.id, status: "OPEN" },
    data: {
      status: "CLOSED", closeReason: outcome.reason, exitPrice: outcome.exitPrice, pnl,
      closedAt: outcome.at, closedBy: outcome.closedBy, simulated: outcome.simulated ?? false,
    },
  });
  if (claimed.count === 0) throw new ValidationError(ALREADY_CLOSED);
  const stake = dec(trade.stake);
  const payout = stake.plus(pnl);
  const legs: Leg[] = [{ accountId: trade.accountId, symbol: "USD", bucket: "LOCKED", amount: stake.neg() }];
  if (payout.gt(0)) legs.push({ accountId: trade.accountId, symbol: "USD", bucket: "AVAILABLE", amount: payout });
  await post(tx, {
    legs,
    type: "TRADE_CLOSE",
    actorId: outcome.actorId,
    reason: CLOSE_REASON_LABEL[outcome.reason],
    reference: trade.reference,
    idempotencyKey: `trade:${trade.id}:close`,
  });
  return tx.trade.findUniqueOrThrow({ where: { id: trade.id } });
}

export type SystemDecision =
  | { kind: "close"; reason: "EXPIRY" | "TAKE_PROFIT" | "STOP_LOSS"; exitPrice: Prisma.Decimal; at: Date }
  /** Nothing has happened yet. */
  | { kind: "open" }
  /** Expired moments ago: the expiry candle may not be published yet. */
  | { kind: "wait" }
  /**
   * No expiry price can be given. Never guess. `permanent`: the history was read and holds nothing recent enough (or the
   * instrument has no feed to read); otherwise the feed failed and a retry may still find the real result.
   */
  | { kind: "unavailable"; permanent: boolean };

type Window = { start: number; end: number };

/** Splits a window so no single feed call asks for more candles than it can return. An empty window yields nothing. */
function fitWindow(interval: Interval, window: Window): Window[] {
  const out: Window[] = [];
  const span = MAX_WINDOW_CANDLES * INTERVAL_MS[interval];
  for (let start = window.start; start < window.end; start += span) out.push({ start, end: Math.min(window.end, start + span) });
  return out;
}

/** The feed answers for the window it was asked about; a candle outside it is never trusted. */
const inside = (candles: Candle[], window: Window, interval: Interval): Candle[] =>
  candles.filter((candle) => candle.openTime >= window.start && candle.openTime + INTERVAL_MS[interval] <= window.end);

/**
 * The price at the expiry moment: the open of the 1-second candle that starts then; if that second had no trades, the close of
 * the latest earlier candle, but only one at most a minute old (1-second candles) or an hour old (1-minute candles). Null when
 * nothing that recent is known. Throws FeedError when the history cannot be read.
 */
async function expiryPrice(feed: PriceFeed, instrument: Instrument, expiresMs: number): Promise<Prisma.Decimal | null> {
  const seconds: Window = { start: expiresMs - EXPIRY_LOOKBACK_1S_MS, end: expiresMs + 1_000 };
  const fromSeconds = priceAt(inside(await instrumentCandles(feed, instrument, "1s", seconds.start, seconds.end), seconds, "1s"), expiresMs);
  if (fromSeconds) return fromSeconds;
  // Only whole closed minutes: the minute containing the expiry is not asked for.
  const minutesEnd = Math.floor(expiresMs / 60_000) * 60_000;
  const minutes: Window = { start: minutesEnd - EXPIRY_LOOKBACK_1M_MS, end: minutesEnd };
  return priceAt(inside(await instrumentCandles(feed, instrument, "1m", minutes.start, minutes.end), minutes, "1m"), expiresMs);
}

/**
 * What the market did to this trade by `now`: the first take-profit or stop-loss touch before expiry, else (once expired and
 * the grace period has passed) the price at the expiry moment. Reads candles only for trades that can have closed.
 */
export async function resolveSystemClose(feed: PriceFeed, trade: TradeWithInstrument, now: Date): Promise<SystemDecision> {
  if (isSimulation()) return resolveSimulatedClose(trade, now);
  const expiresMs = trade.expiresAt.getTime();
  const nowMs = now.getTime();
  const expired = nowMs >= expiresMs;
  if (expired && nowMs < expiresMs + EXPIRY_GRACE_MS) return { kind: "wait" };
  try {
    if (trade.takeProfit || trade.stopLoss) {
      const targets = {
        direction: trade.direction,
        takeProfit: trade.takeProfit ? dec(trade.takeProfit) : null,
        stopLoss: trade.stopLoss ? dec(trade.stopLoss) : null,
      };
      for (const scan of scanWindows(trade.openedAt.getTime(), Math.min(nowMs, expiresMs))) {
        for (const window of fitWindow(scan.interval, scan)) {
          const candles = inside(await instrumentCandles(feed, trade.instrument, scan.interval, window.start, window.end), window, scan.interval);
          const touch = firstTouch(candles, targets);
          if (touch) return { kind: "close", reason: touch.reason, exitPrice: touch.price, at: new Date(touch.at) };
        }
      }
    }
    if (!expired) return { kind: "open" };
    const exit = await expiryPrice(feed, trade.instrument, expiresMs);
    return exit ? { kind: "close", reason: "EXPIRY", exitPrice: exit, at: trade.expiresAt } : { kind: "unavailable", permanent: true };
  } catch (error) {
    if (error instanceof FeedError) {
      console.warn(`[trades] candles unavailable for ${trade.reference}: ${error.message}`);
      return { kind: "unavailable", permanent: !trade.instrument.feedSymbol };
    }
    throw error;
  }
}

export type SettleResult = "closed" | "already-closed" | "open" | "wait" | "unavailable";

/** Posts the system's close. No feed call happens here: the candles were read before this transaction opens. */
async function settleWith(
  db: PrismaClient,
  trade: TradeWithInstrument,
  decision: Extract<SystemDecision, { kind: "close" }>,
): Promise<"closed" | "already-closed"> {
  const pnl = computePnl({ stake: trade.stake, leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice, exit: decision.exitPrice });
  try {
    await db.$transaction(
      (tx) => closeInTx(tx, trade, { reason: decision.reason, exitPrice: decision.exitPrice, pnl, at: decision.at, closedBy: null, actorId: null, simulated: false }),
      TX,
    );
    return "closed";
  } catch (error) {
    if (error instanceof ValidationError && error.message === ALREADY_CLOSED) return "already-closed";
    throw error;
  }
}

/** The system's own close of one trade (expiry, take-profit, stop-loss). Idempotent: a closed trade is left alone. */
export async function settleTrade(db: PrismaClient, feed: PriceFeed, tradeId: string, now: Date = new Date()): Promise<SettleResult> {
  const trade = await db.trade.findUnique({ where: { id: tradeId }, include: { instrument: true } });
  if (!trade || trade.status !== "OPEN") return "already-closed";
  const decision = await resolveSystemClose(feed, trade, now);
  if (decision.kind !== "close") return decision.kind;
  return settleWith(db, trade, decision);
}

/** How long past expiry a trade may stay unsettleable before the sweep complains (once per sweep, with a count only). */
const STUCK_AFTER_MS = 3_600_000;
const SWEEP_LIMIT = 100;
const SWEEP_POOL = 500;
const LAZY_LIMIT = 25;
const LAZY_POOL = 100;

/** Fisher-Yates. `random` returns a number in [0, 1); injectable so tests are deterministic. */
export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Every open trade that may have closed: expired ones and ones with a take-profit or stop-loss. Used by the cron and the lazy hooks.
 * A trade that cannot be settled (no candles, a delisted pair) must not starve the rest, so the sweep takes a larger pool of due
 * trades, shuffles it and settles the first `limit`: stuck trades use only a fraction of each sweep.
 */
export async function settleDue(
  db: PrismaClient,
  feed: PriceFeed,
  options: { userId?: string; now?: Date; limit?: number; pool?: number; random?: () => number } = {},
): Promise<{ checked: number; closed: number; pending: number }> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? SWEEP_LIMIT;
  const candidates = await db.trade.findMany({
    where: {
      status: "OPEN",
      ...(options.userId ? { userId: options.userId } : {}),
      OR: [{ expiresAt: { lte: now } }, { takeProfit: { not: null } }, { stopLoss: { not: null } }],
    },
    orderBy: { expiresAt: "asc" },
    take: Math.max(options.pool ?? SWEEP_POOL, limit),
    select: { id: true, expiresAt: true },
  });
  const batch = shuffled(candidates, options.random).slice(0, limit);
  let closed = 0;
  let pending = 0;
  let stuck = 0;
  for (const { id, expiresAt } of batch) {
    try {
      const result = await settleTrade(db, feed, id, now);
      if (result === "closed") closed += 1;
      else if (result === "wait" || result === "unavailable") {
        pending += 1;
        if (result === "unavailable" && now.getTime() - expiresAt.getTime() > STUCK_AFTER_MS) stuck += 1;
      }
    } catch (error) {
      pending += 1;
      console.error(`[trades] settlement of ${id} failed`, error);
    }
  }
  if (stuck > 0) console.warn(`[trades] ${stuck} trade(s) expired more than an hour ago still cannot be settled`);
  return { checked: batch.length, closed, pending };
}

const lastLazyRun = new Map<string, number>();

/** Settles one user's due trades, at most every 5 seconds per server instance. Never throws: a read must not fail because of it. */
export async function settleUserLazily(db: PrismaClient, feed: PriceFeed, userId: string, now: Date = new Date()): Promise<void> {
  const last = lastLazyRun.get(userId);
  if (last !== undefined && now.getTime() >= last && now.getTime() - last < LAZY_INTERVAL_MS) return;
  if (lastLazyRun.size > 10_000) lastLazyRun.clear();
  lastLazyRun.set(userId, now.getTime());
  try {
    await settleDue(db, feed, { userId, now, limit: LAZY_LIMIT, pool: LAZY_POOL });
  } catch (error) {
    console.error("[trades] lazy settlement failed", error);
  }
}

/** Why an administrator's live close replaced the system's expiry close: a permanent gap in the history, or a feed outage lasting 24 hours. */
export type LiveFallback = "permanent" | "feed-outage-after-24h";

/**
 * Closes at the current live price (the owner, or an admin on any account). First asks what the market already did: a trade
 * whose take-profit or stop-loss was touched, or which expired, is settled by the system instead, so a live close can never
 * replace a result that already happened. The live price is read through the price service on the root client, before the
 * transaction opens, and only the price it returns is used.
 */
export async function closeAtLive(
  db: PrismaClient,
  feed: PriceFeed,
  trade: TradeWithInstrument,
  options: {
    reason: "USER" | "ADMIN_LIVE";
    actorId: string;
    now: Date;
    after?: (tx: Tx, closed: Trade, info: { fallback: LiveFallback | null }) => Promise<void>;
  },
): Promise<Trade> {
  if (trade.status !== "OPEN") throw new ValidationError(ALREADY_CLOSED);
  const decision = await resolveSystemClose(feed, trade, options.now);
  if (decision.kind === "close") {
    const result = await settleWith(db, trade, decision);
    throw new ValidationError(result === "closed" ? `This trade had already closed (${CLOSE_REASON_LABEL[decision.reason]})` : ALREADY_CLOSED);
  }
  if (decision.kind === "wait") throw new ValidationError("This trade has expired and is being settled. Refresh in a moment");
  // An expired trade whose expiry price can never be found would keep its stake locked for ever. Only an administrator may close
  // it at the live price instead (never the owner), only when the instrument has a feed to give that price, and, if the gap is just
  // a feed outage, only once the trade has been stuck for a day: until then the real result may still be readable.
  let fallback: LiveFallback | null = null;
  if (decision.kind === "unavailable") {
    const sinceExpiry = options.now.getTime() - trade.expiresAt.getTime();
    const allowed = options.reason === "ADMIN_LIVE" && sinceExpiry >= 0 && !!trade.instrument.feedSymbol
      && (decision.permanent || sinceExpiry >= STUCK_TRADE_COOLOFF_MS);
    if (!allowed) throw new PriceUnavailableError();
    fallback = decision.permanent ? "permanent" : "feed-outage-after-24h";
  }

  await refreshQuotes(db, feed, options.now);
  const price = await freshInstrumentPrice(db, trade.instrumentId, options.now);
  const pnl = computePnl({ stake: trade.stake, leverage: trade.leverage, direction: trade.direction, entry: trade.entryPrice, exit: price });
  return db.$transaction(async (tx) => {
    const closed = await closeInTx(tx, trade, {
      reason: options.reason, exitPrice: price, pnl, at: options.now,
      closedBy: options.reason === "ADMIN_LIVE" ? options.actorId : null, actorId: options.actorId, simulated: false,
    });
    if (options.after) await options.after(tx, closed, { fallback });
    return closed;
  }, TX);
}

/** "Close now" from My trades. Trading locks do not stop a user closing: closing only reduces risk. */
export async function closeTradeByUser(db: PrismaClient, feed: PriceFeed, input: { userId: string; tradeId: string; now?: Date }): Promise<Trade> {
  const trade = await db.trade.findUnique({ where: { id: input.tradeId }, include: { instrument: true } });
  if (!trade || trade.userId !== input.userId) throw new NotFoundError("Unknown trade");
  return closeAtLive(db, feed, trade, { reason: "USER", actorId: input.userId, now: input.now ?? new Date() });
}
