import { describe, expect, it } from "vitest";
import { CATALOG } from "../../../prisma/data/assets";
import { INSTRUMENTS, LISTED_CRYPTO } from "../../../prisma/data/instruments";

describe("the instrument list", () => {
  it("has unique symbols and plain Binance symbols", () => {
    expect(new Set(INSTRUMENTS.map((i) => i.symbol)).size).toBe(INSTRUMENTS.length);
    for (const i of INSTRUMENTS) if (i.feedSymbol) expect(i.feedSymbol, i.symbol).toMatch(/^[A-Z0-9]{2,20}$/);
  });

  it("gives every feed symbol to at most one instrument", () => {
    const feeds = INSTRUMENTS.flatMap((i) => (i.feedSymbol ? [i.feedSymbol] : []));
    expect(new Set(feeds).size).toBe(feeds.length);
  });

  it("links every instrument with an asset to a catalog asset of the right kind", () => {
    const kinds = new Map(CATALOG.map((a) => [a.symbol, a.kind]));
    for (const i of INSTRUMENTS) {
      if (!i.assetSymbol) continue;
      const expected = i.category === "FOREX" ? "FIAT" : i.category === "STOCK" ? "STOCK" : "CRYPTO";
      expect(kinds.get(i.assetSymbol), i.symbol).toBe(expected);
    }
  });

  it("quotes inverted forex pairs as USDT per unit of the fiat, linked to a catalog fiat asset", () => {
    const inverted = INSTRUMENTS.filter((i) => i.invert);
    expect(inverted.length).toBeGreaterThan(0);
    for (const i of inverted) {
      expect(i.category, i.symbol).toBe("FOREX");
      expect(i.feedSymbol, i.symbol).toBe(`USDT${i.assetSymbol}`);
      expect(i.symbol, i.symbol).toBe(`${i.assetSymbol}USD`);
    }
    expect(INSTRUMENTS.find((i) => i.symbol === "ZARUSD")).toMatchObject({ assetSymbol: "ZAR", feedSymbol: "USDTZAR", invert: true });
    expect(INSTRUMENTS.find((i) => i.symbol === "TRYUSD")).toMatchObject({ assetSymbol: "TRY", feedSymbol: "USDTTRY", invert: true });
    expect(INSTRUMENTS.find((i) => i.symbol === "BRLUSD")).toMatchObject({ assetSymbol: "BRL", feedSymbol: "USDTBRL", invert: true });
    expect(INSTRUMENTS.filter((i) => i.category !== "FOREX").every((i) => !i.invert)).toBe(true);
  });

  it("includes every listed catalog crypto, every catalog stock, listed forex pairs, commodities and gold", () => {
    expect(INSTRUMENTS.filter((i) => i.category === "CRYPTO").length).toBe(Object.keys(LISTED_CRYPTO).length);
    expect(INSTRUMENTS.filter((i) => i.category === "STOCK").length).toBe(CATALOG.filter((a) => a.kind === "STOCK").length);
    expect(INSTRUMENTS.filter((i) => i.category === "STOCK").every((i) => i.feedSymbol === null)).toBe(true);
    expect(INSTRUMENTS.find((i) => i.symbol === "XAU")).toMatchObject({ category: "COMMODITY", feedSymbol: "PAXGUSDT", assetSymbol: null });
    expect(INSTRUMENTS.find((i) => i.symbol === "EURUSD")).toMatchObject({ category: "FOREX", assetSymbol: "EUR" });
    expect(INSTRUMENTS.filter((i) => i.category === "FOREX").length).toBe(12);
    expect(INSTRUMENTS.find((i) => i.symbol === "GBPUSD")).toMatchObject({ category: "FOREX", assetSymbol: "GBP", feedSymbol: null });
    expect(INSTRUMENTS.filter((i) => i.category === "COMMODITY").map((i) => i.symbol)).toEqual(["XAU", "XAG", "XPT", "WTI", "NG"]);
    for (const i of INSTRUMENTS.filter((i) => i.category === "COMMODITY" && !i.feedSymbol)) expect(Number(i.basePrice), i.symbol).toBeGreaterThan(0);
    expect(INSTRUMENTS.some((i) => i.symbol === "USDT")).toBe(false);
  });
});
