import { describe, expect, it } from "vitest";
import type { Instrument, Trade } from "@/generated/prisma/client";
import { dec } from "@/lib/ledger/decimal";
import type { Direction } from "@/lib/trades/labels";
import { resolveSimulatedClose, simulatedTouch } from "@/lib/trades/simulation";
import type { TradeWithInstrument } from "@/lib/trades/settle";

const T0 = Date.parse("2026-12-07T10:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000);

const touch = (direction: Direction, price: string, takeProfit: string | null, stopLoss: string | null) =>
  simulatedTouch({ direction, price: dec(price), takeProfit: takeProfit ? dec(takeProfit) : null, stopLoss: stopLoss ? dec(stopLoss) : null });

function trade(price: string | null, extra: Partial<Trade> = {}): TradeWithInstrument {
  return {
    id: "t1", reference: "TRD-1", direction: "BUY", entryPrice: dec("100"), takeProfit: dec("110"), stopLoss: dec("90"),
    openedAt: at(0), expiresAt: at(120), ...extra,
    instrument: { price: price === null ? null : dec(price) } as Instrument,
  } as TradeWithInstrument;
}

describe("simulatedTouch", () => {
  it("Buy and Sell cross their stop-loss and take-profit, at the level inclusive", () => {
    expect(touch("BUY", "90", "110", "90")).toMatchObject({ reason: "STOP_LOSS" });
    expect(touch("BUY", "89.99", "110", "90")).toMatchObject({ reason: "STOP_LOSS" });
    expect(touch("BUY", "110", "110", "90")).toMatchObject({ reason: "TAKE_PROFIT" });
    expect(touch("BUY", "110.01", "110", "90")).toMatchObject({ reason: "TAKE_PROFIT" });
    expect(touch("BUY", "100", "110", "90")).toBeNull();
    expect(touch("SELL", "110", "90", "110")).toMatchObject({ reason: "STOP_LOSS" });
    expect(touch("SELL", "111", "90", "110")).toMatchObject({ reason: "STOP_LOSS" });
    expect(touch("SELL", "90", "90", "110")).toMatchObject({ reason: "TAKE_PROFIT" });
    expect(touch("SELL", "89", "90", "110")).toMatchObject({ reason: "TAKE_PROFIT" });
    expect(touch("SELL", "100", "90", "110")).toBeNull();
    expect(touch("BUY", "90", "110", "90")?.level.toFixed()).toBe("90");
  });

  it("stop-loss is checked first", () => {
    // Impossible for a real trade, but the order is the rule: both levels crossed by one price.
    expect(touch("BUY", "100", "95", "105")).toMatchObject({ reason: "STOP_LOSS" });
  });

  it("no targets never touch", () => {
    expect(touch("BUY", "1", null, null)).toBeNull();
    expect(touch("SELL", "1000", null, null)).toBeNull();
    expect(touch("BUY", "111", null, "90")).toBeNull();
  });
});

describe("resolveSimulatedClose", () => {
  it("P is null and the trade is not expired: stays OPEN", () => {
    expect(resolveSimulatedClose(trade(null), at(10))).toEqual({ kind: "open" });
  });
  it("P is null and the trade is expired: unavailable, not permanent", () => {
    expect(resolveSimulatedClose(trade(null), at(120))).toEqual({ kind: "unavailable", permanent: false });
  });
  it("P crosses the stop-loss: closes at the SL level, stamped now", () => {
    const decision = resolveSimulatedClose(trade("85"), at(10));
    expect(decision).toMatchObject({ kind: "close", reason: "STOP_LOSS", at: at(10) });
    expect(decision.kind === "close" && decision.exitPrice.toFixed()).toBe("90");
  });
  it("P crosses the take-profit: closes at the TP level", () => {
    const decision = resolveSimulatedClose(trade("120", { direction: "BUY" }), at(10));
    expect(decision).toMatchObject({ kind: "close", reason: "TAKE_PROFIT" });
    expect(decision.kind === "close" && decision.exitPrice.toFixed()).toBe("110");
  });
  it("a touch on an expired trade is stamped at the expiry, not later", () => {
    expect(resolveSimulatedClose(trade("85"), at(500))).toMatchObject({ kind: "close", reason: "STOP_LOSS", at: at(120) });
  });
  it("expired without a touch: closes at the current price, stamped at expiry", () => {
    const decision = resolveSimulatedClose(trade("101.5"), at(500));
    expect(decision).toMatchObject({ kind: "close", reason: "EXPIRY", at: at(120) });
    expect(decision.kind === "close" && decision.exitPrice.toFixed()).toBe("101.5");
  });
  it("not expired and no touch: stays OPEN", () => {
    expect(resolveSimulatedClose(trade("101.5"), at(119))).toEqual({ kind: "open" });
  });
  it("expiry has no grace wait", () => {
    expect(resolveSimulatedClose(trade("101.5"), at(120))).toMatchObject({ kind: "close", reason: "EXPIRY" });
  });
});
