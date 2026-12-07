import { afterEach, describe, expect, it, vi } from "vitest";
import { feedMode, getFeed, getMarketFeed } from "@/lib/markets/feed";
import { FeedError } from "@/lib/markets/types";

describe("feedMode", () => {
  it("uses the stub only when asked and never in production", () => {
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "development" })).toBe("stub");
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "test" })).toBe("stub");
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "production" })).toBe("binance");
    expect(feedMode({ PRICE_FEED: "STUB", NODE_ENV: "development" })).toBe("binance");
    expect(feedMode({ NODE_ENV: "development" })).toBe("binance");
  });
});

describe("getFeed", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("in simulation getFeed refuses every call and getMarketFeed still follows PRICE_FEED", async () => {
    vi.stubEnv("PRICE_FEED", "stub");
    vi.stubEnv("SIMULATION_MODE", "true");
    const feed = getFeed();
    expect(feed.name).toBe("simulation");
    await expect(feed.tickers(["BTCUSDT"])).rejects.toThrow(new FeedError("Simulation mode: the market feed is not used"));
    await expect(feed.candles("BTCUSDT", "1s", 0, 1000)).rejects.toBeInstanceOf(FeedError);
    expect(getMarketFeed().name).toBe("stub");
    vi.stubEnv("SIMULATION_MODE", "false");
    expect(getFeed().name).toBe("stub");
  });
});
