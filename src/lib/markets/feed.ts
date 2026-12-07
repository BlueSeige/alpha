import { createBinanceFeed } from "@/lib/markets/binance";
import { createSimulationFeed } from "@/lib/markets/simulation-feed";
import { createStubFeed } from "@/lib/markets/stub-feed";
import type { PriceFeed } from "@/lib/markets/types";
import { isSimulation } from "@/lib/simulation";

/** PRICE_FEED=stub selects the deterministic stub, except in production where it is ignored. */
export function feedMode(env: Record<string, string | undefined> = process.env): "stub" | "binance" {
  return env.PRICE_FEED === "stub" && env.NODE_ENV !== "production" ? "stub" : "binance";
}

let current: PriceFeed | null = null;
let simulationFeed: PriceFeed | null = null;

/**
 * The real market feed (Binance, or the stub), one per server instance so its short price cache is shared by every request.
 * Simulation mode never uses it, except for the admin's explicit "Load current market prices".
 */
export function getMarketFeed(): PriceFeed {
  const mode = feedMode();
  if (!current || current.name !== mode) current = mode === "stub" ? createStubFeed() : createBinanceFeed();
  return current;
}

/** The feed every price and settlement path uses: the market feed, or in Simulation mode one that refuses every call. */
export function getFeed(): PriceFeed {
  if (!isSimulation()) return getMarketFeed();
  simulationFeed ??= createSimulationFeed();
  return simulationFeed;
}
