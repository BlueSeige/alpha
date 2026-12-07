import { createBinanceFeed } from "@/lib/markets/binance";
import { createStubFeed } from "@/lib/markets/stub-feed";
import type { PriceFeed } from "@/lib/markets/types";

/** PRICE_FEED=stub selects the deterministic stub, except in production where it is ignored. */
export function feedMode(env: Record<string, string | undefined> = process.env): "stub" | "binance" {
  return env.PRICE_FEED === "stub" && env.NODE_ENV !== "production" ? "stub" : "binance";
}

let current: PriceFeed | null = null;

/** One feed per server instance, so its short price cache is shared by every request. */
export function getFeed(): PriceFeed {
  const mode = feedMode();
  if (!current || current.name !== mode) current = mode === "stub" ? createStubFeed() : createBinanceFeed();
  return current;
}
