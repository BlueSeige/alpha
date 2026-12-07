import { beforeEach, describe, expect, it, vi } from "vitest";

const setInstrumentPrice = vi.fn();
const loadMarketPrices = vi.fn();
const getFeed = vi.fn();
const getMarketFeed = vi.fn();
vi.mock("@/lib/admin/run-action", () => ({
  runAdminAction: async (fn: (admin: { id: string }) => Promise<string>) => ({ ok: true, message: await fn({ id: "session-admin" }) }),
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/markets/admin-prices", () => ({
  setInstrumentPrice: (...args: unknown[]) => setInstrumentPrice(...args),
  loadMarketPrices: (...args: unknown[]) => loadMarketPrices(...args),
}));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => getFeed(), getMarketFeed: () => getMarketFeed() }));

import { loadMarketPricesAction, setInstrumentPriceAction } from "@/actions/admin/prices";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
};

beforeEach(() => {
  setInstrumentPrice.mockReset().mockResolvedValue({ symbol: "BTC", oldPrice: "50000", newPrice: "51000", closed: [] });
  loadMarketPrices.mockReset().mockResolvedValue({ updated: 3, unchanged: 1, missing: [], closedTrades: 0 });
  getFeed.mockReset().mockReturnValue({ name: "simulation" });
  getMarketFeed.mockReset().mockReturnValue({ name: "binance" });
});

describe("setInstrumentPriceAction", () => {
  it("passes the form fields and the session admin to setInstrumentPrice", async () => {
    const result = await setInstrumentPriceAction(form({ actorId: "someone-else", symbol: "BTC", price: " 51000 ", reason: "Round number" }));
    expect(result).toEqual({ ok: true, message: "BTC set to 51000 USD." });
    expect(setInstrumentPrice).toHaveBeenCalledWith({}, { actorId: "session-admin", symbol: "BTC", price: "51000", reason: "Round number" });
  });

  it("reports the trades the price closed", async () => {
    setInstrumentPrice.mockResolvedValue({ symbol: "BTC", oldPrice: "50000", newPrice: "51000", closed: [{ reference: "TRD-1", reason: "TAKE_PROFIT" }] });
    expect(await setInstrumentPriceAction(form({ symbol: "BTC", price: "51000", reason: "x" }))).toEqual({ ok: true, message: "BTC set to 51000 USD. 1 trade closed." });
    setInstrumentPrice.mockResolvedValue({ symbol: "BTC", oldPrice: "50000", newPrice: "51000", closed: [{ reference: "A", reason: "EXPIRY" }, { reference: "B", reason: "STOP_LOSS" }] });
    expect(await setInstrumentPriceAction(form({ symbol: "BTC", price: "51000", reason: "x" }))).toMatchObject({ message: "BTC set to 51000 USD. 2 trades closed." });
  });
});

describe("loadMarketPricesAction", () => {
  it("loads with the market feed, never getFeed", async () => {
    const result = await loadMarketPricesAction(form({ reason: "Start of day" }));
    expect(result).toEqual({ ok: true, message: "Loaded 3 prices, 1 unchanged." });
    expect(loadMarketPrices).toHaveBeenCalledWith({}, { name: "binance" }, { actorId: "session-admin", reason: "Start of day" });
    expect(getMarketFeed).toHaveBeenCalledTimes(1);
    expect(getFeed).not.toHaveBeenCalled();
  });

  it("names the instruments the feed did not price", async () => {
    loadMarketPrices.mockResolvedValue({ updated: 1, unchanged: 0, missing: ["EURUSD", "XAU"], closedTrades: 0 });
    expect(await loadMarketPricesAction(form({ reason: "x" }))).toEqual({ ok: true, message: "Loaded 1 price, 0 unchanged. No market price for EURUSD, XAU." });
  });
});
