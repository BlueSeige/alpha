import { beforeEach, describe, expect, it, vi } from "vitest";

const openTrade = vi.fn();
const convert = vi.fn();
vi.mock("@/lib/user-action", () => ({
  runUserAction: async (fn: (user: { id: string }) => Promise<string>) => ({ ok: true, message: await fn({ id: "session-user" }) }),
}));
vi.mock("@/lib/mode-server", () => ({ getAccountMode: async () => "DEMO" }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => ({ name: "test" }) }));
vi.mock("@/lib/trades/open", () => ({ openTrade: (...args: unknown[]) => openTrade(...args) }));
vi.mock("@/lib/trades/swap", () => ({ convert: (...args: unknown[]) => convert(...args) }));
vi.mock("@/lib/trades/settle", () => ({ closeTradeByUser: vi.fn() }));
vi.mock("@/lib/trades/queries", () => ({ toggleWatch: vi.fn() }));

import { convertAction, openTradeAction } from "@/actions/trades";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
};

beforeEach(() => {
  openTrade.mockReset().mockResolvedValue({ trade: { reference: "TRD-ABCDEFGH", direction: "BUY", entryPrice: { toFixed: () => "50000" } }, replayed: false });
  convert.mockReset().mockResolvedValue({ swap: { toAmount: { toFixed: () => "0.002" } }, replayed: false });
});

describe("openTradeAction", () => {
  it("ignores a user id or mode in the form and passes the rest through", async () => {
    const result = await openTradeAction(form({
      userId: "someone-else", mode: "REAL", symbol: "btc", direction: "BUY", stake: " 100 ", leverage: "5", durationSeconds: "120",
      takeProfit: "51000", stopLoss: "49000", idempotencyKey: "k1",
    }));
    expect(result).toEqual({ ok: true, message: "Buy trade TRD-ABCDEFGH opened at 50000 USD." });
    expect(openTrade).toHaveBeenCalledWith({}, { name: "test" }, {
      userId: "session-user", mode: "DEMO", symbol: "btc", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120",
      takeProfit: undefined, stopLoss: undefined, idempotencyKey: "k1",
    });
  });

  it("sends the take-profit and stop-loss only when Use TP/SL is ticked", async () => {
    await openTradeAction(form({ symbol: "BTC", direction: "SELL", stake: "5", leverage: "1", durationSeconds: "600", useTargets: "on", takeProfit: "49000", stopLoss: " ", idempotencyKey: "k2" }));
    expect(openTrade.mock.calls[0][2]).toMatchObject({ takeProfit: "49000", stopLoss: undefined });
  });
});

describe("convertAction", () => {
  it("uses the session user and the active mode", async () => {
    await convertAction(form({ from: "USD", to: "BTC", amount: "100", mode: "REAL", idempotencyKey: "k3" }));
    expect(convert).toHaveBeenCalledWith({}, { name: "test" }, { userId: "session-user", mode: "DEMO", from: "USD", to: "BTC", amount: "100", idempotencyKey: "k3" });
  });
});
