import { FeedError, type PriceFeed } from "@/lib/markets/types";

const REFUSED = "Simulation mode: the market feed is not used";

/** The feed in Simulation mode: every call is refused, so no code path can reach the network by accident. */
export function createSimulationFeed(): PriceFeed {
  return {
    name: "simulation",
    tickers: () => Promise.reject(new FeedError(REFUSED)),
    candles: () => Promise.reject(new FeedError(REFUSED)),
  };
}
