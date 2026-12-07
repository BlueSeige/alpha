import { describe, expect, it } from "vitest";
import { feedMode } from "@/lib/markets/feed";

describe("feedMode", () => {
  it("uses the stub only when asked and never in production", () => {
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "development" })).toBe("stub");
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "test" })).toBe("stub");
    expect(feedMode({ PRICE_FEED: "stub", NODE_ENV: "production" })).toBe("binance");
    expect(feedMode({ PRICE_FEED: "STUB", NODE_ENV: "development" })).toBe("binance");
    expect(feedMode({ NODE_ENV: "development" })).toBe("binance");
  });
});
