// Browser-safe: client components import this file, so it must not import Prisma's runtime or any Node module.
import type { InstrumentCategory, TradeCloseReason } from "@/generated/prisma/enums";

export const DURATIONS = [120, 600, 1800, 3600, 86400] as const;
export type DurationSeconds = (typeof DURATIONS)[number];
export const DURATION_LABEL: Record<DurationSeconds, string> = {
  120: "2 minutes", 600: "10 minutes", 1800: "30 minutes", 3600: "1 hour", 86400: "1 day",
};
export const SHORT_DURATION: Record<DurationSeconds, string> = { 120: "2m", 600: "10m", 1800: "30m", 3600: "1h", 86400: "1d" };

export const LEVERAGE = { min: 1, max: 100, default: 5 } as const;

/** USD limits, as decimal strings. One place to change them. */
export const MIN_STAKE_USD = "1";
export const MIN_SWAP_USD = "1";
export const MAX_OPEN_TRADES = 20;

export type Direction = "BUY" | "SELL";
export const DIRECTION_LABEL: Record<Direction, string> = { BUY: "Buy", SELL: "Sell" };

export const CLOSE_REASON_LABEL: Record<TradeCloseReason, string> = {
  EXPIRY: "Expired",
  TAKE_PROFIT: "Take profit",
  STOP_LOSS: "Stop loss",
  USER: "Closed by you",
  ADMIN_LIVE: "Closed by admin",
  ADMIN_RESULT: "Simulated result",
  ADMIN_PRICE: "Closed by admin at a set price",
};

export const CATEGORY_LABEL: Record<InstrumentCategory, string> = { CRYPTO: "Crypto", STOCK: "Stock", FOREX: "Forex", COMMODITY: "Commodities" };
export const MARKET_TABS: readonly InstrumentCategory[] = ["CRYPTO", "STOCK", "FOREX", "COMMODITY"];
export const TICKET_CATEGORIES: readonly InstrumentCategory[] = ["CRYPTO", "FOREX", "COMMODITY"];

export const SIMULATED_LABEL = "Simulated result set by admin";
export const DEMO_BANNER = "Demo account: results are simulated";
export const RESULT_DEMO_ONLY = "Results can only be set on demo accounts";
export const ALREADY_CLOSED = "This trade is already closed";
export const STOCK_NOTE = "Indicative price, trading not available";
export const FOREX_NOTE = "Forex and gold are priced from Binance USDT pairs (USDT shown as USD), so they can differ slightly from interbank rates.";
