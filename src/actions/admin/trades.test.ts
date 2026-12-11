import { beforeEach, describe, expect, it, vi } from "vitest";

const closeTradeAtPrice = vi.fn();
const closeTradeAtLivePrice = vi.fn();
const closeTradeWithResult = vi.fn();
const addTradeProfit = vi.fn();
vi.mock("@/lib/admin/run-action", () => ({
  runAdminAction: async (fn: (admin: { id: string }) => Promise<string>) => ({ ok: true, message: await fn({ id: "session-admin" }) }),
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => ({ name: "test" }) }));
vi.mock("@/lib/trades/admin", () => ({
  closeTradeAtPrice: (...args: unknown[]) => closeTradeAtPrice(...args),
  closeTradeAtLivePrice: (...args: unknown[]) => closeTradeAtLivePrice(...args),
  closeTradeWithResult: (...args: unknown[]) => closeTradeWithResult(...args),
  addTradeProfit: (...args: unknown[]) => addTradeProfit(...args),
}));

import { addTradeProfitAction, closeTradeAtLiveAction, closeTradeAtPriceAction, closeTradeWithResultAction } from "@/actions/admin/trades";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
};

beforeEach(() => {
  closeTradeAtPrice.mockReset().mockResolvedValue({ reference: "TRD-ABCDEFGH", pnl: "10" });
  closeTradeAtLivePrice.mockReset().mockResolvedValue({ reference: "TRD-ABCDEFGH" });
  closeTradeWithResult.mockReset().mockResolvedValue({ reference: "TRD-ABCDEFGH" });
  addTradeProfit.mockReset().mockResolvedValue({ reference: "TRD-ABCDEFGH", profit: "15" });
});

describe("closeTradeAtPriceAction", () => {
  it("passes the session admin and the form fields to closeTradeAtPrice", async () => {
    const result = await closeTradeAtPriceAction(form({ actorId: "other", tradeId: "t1", price: " 51000 ", reason: "Demo" }));
    expect(result).toEqual({ ok: true, message: "Trade TRD-ABCDEFGH closed at 51000 USD" });
    expect(closeTradeAtPrice).toHaveBeenCalledWith({}, { actorId: "session-admin", tradeId: "t1", price: "51000", reason: "Demo" });
  });
});

describe("closeTradeAtLiveAction", () => {
  it("passes the session admin, the feed and the trade id", async () => {
    const result = await closeTradeAtLiveAction(form({ actorId: "other", tradeId: "t1" }));
    expect(result).toEqual({ ok: true, message: "Trade TRD-ABCDEFGH closed at the live price" });
    expect(closeTradeAtLivePrice).toHaveBeenCalledWith({}, { name: "test" }, { actorId: "session-admin", tradeId: "t1" });
  });
});

describe("closeTradeWithResultAction", () => {
  it("passes the session admin, the result and the reason", async () => {
    const result = await closeTradeWithResultAction(form({ actorId: "other", tradeId: "t1", pnl: "25", reason: "Demo" }));
    expect(result).toEqual({ ok: true, message: "Trade TRD-ABCDEFGH closed with a result" });
    expect(closeTradeWithResult).toHaveBeenCalledWith({}, { actorId: "session-admin", tradeId: "t1", pnl: "25", reason: "Demo" });
  });
});

describe("addTradeProfitAction", () => {
  it("passes the session admin, the trimmed amount and the reason", async () => {
    const result = await addTradeProfitAction(form({ actorId: "other", tradeId: "t1", amount: " 15 ", reason: "Demo" }));
    expect(result).toEqual({ ok: true, message: "Trade TRD-ABCDEFGH got a profit of 15 USD" });
    expect(addTradeProfit).toHaveBeenCalledWith({}, { actorId: "session-admin", tradeId: "t1", amount: "15", reason: "Demo" });
  });
});
