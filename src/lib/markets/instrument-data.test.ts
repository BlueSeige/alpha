import { describe, expect, it } from "vitest";
import { CATALOG } from "../../../prisma/data/assets";
import { INSTRUMENTS, LISTED_CRYPTO } from "../../../prisma/data/instruments";

describe("the instrument list", () => {
  it("has unique symbols and plain Binance symbols", () => {
    expect(new Set(INSTRUMENTS.map((i) => i.symbol)).size).toBe(INSTRUMENTS.length);
    for (const i of INSTRUMENTS) if (i.feedSymbol) expect(i.feedSymbol, i.symbol).toMatch(/^[A-Z0-9]{2,20}$/);
  });

  it("links every instrument with an asset to a catalog asset of the right kind", () => {
    const kinds = new Map(CATALOG.map((a) => [a.symbol, a.kind]));
    for (const i of INSTRUMENTS) {
      if (!i.assetSymbol) continue;
      const expected = i.category === "FOREX" ? "FIAT" : i.category === "STOCK" ? "STOCK" : "CRYPTO";
      expect(kinds.get(i.assetSymbol), i.symbol).toBe(expected);
    }
  });

  it("includes every listed catalog crypto, every catalog stock without a feed, the forex majors and gold", () => {
    expect(INSTRUMENTS.filter((i) => i.category === "CRYPTO").length).toBe(Object.keys(LISTED_CRYPTO).length);
    expect(INSTRUMENTS.filter((i) => i.category === "STOCK").length).toBe(CATALOG.filter((a) => a.kind === "STOCK").length);
    expect(INSTRUMENTS.filter((i) => i.category === "STOCK").every((i) => i.feedSymbol === null)).toBe(true);
    expect(INSTRUMENTS.find((i) => i.symbol === "XAU")).toMatchObject({ category: "COMMODITY", feedSymbol: "PAXGUSDT", assetSymbol: null });
    expect(INSTRUMENTS.find((i) => i.symbol === "EURUSD")).toMatchObject({ category: "FOREX", assetSymbol: "EUR" });
    expect(INSTRUMENTS.some((i) => i.symbol === "USDT")).toBe(false);
  });
});
