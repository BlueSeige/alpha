import { beforeEach, describe, expect, it, vi } from "vitest";

const closeTradeAtPrice = vi.fn();
vi.mock("@/lib/admin/run-action", () => ({
  runAdminAction: async (fn: (admin: { id: string }) => Promise<string>) => ({ ok: true, message: await fn({ id: "session-admin" }) }),
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/trades/admin", () => ({ closeTradeAtPrice: (...args: unknown[]) => closeTradeAtPrice(...args) }));

import { closeTradeAtPriceAction } from "@/actions/admin/trades";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
};

beforeEach(() => {
  closeTradeAtPrice.mockReset().mockResolvedValue({ reference: "TRD-ABCDEFGH", pnl: "10" });
});

describe("closeTradeAtPriceAction", () => {
  it("passes the session admin and the form fields to closeTradeAtPrice", async () => {
    const result = await closeTradeAtPriceAction(form({ actorId: "other", tradeId: "t1", price: " 51000 ", reason: "Demo" }));
    expect(result).toEqual({ ok: true, message: "Trade TRD-ABCDEFGH closed at 51000 USD" });
    expect(closeTradeAtPrice).toHaveBeenCalledWith({}, { actorId: "session-admin", tradeId: "t1", price: "51000", reason: "Demo" });
  });
});
