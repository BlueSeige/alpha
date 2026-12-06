import { describe, expect, it } from "vitest";
import { CATALOG } from "../../prisma/data/assets";

describe("reference catalog", () => {
  it("has the 168 reference assets, split into fiat, crypto and stocks", () => {
    expect(CATALOG).toHaveLength(168);
    const count = (kind: string) => CATALOG.filter((a) => a.kind === kind).length;
    expect(count("FIAT")).toBe(11);
    expect(count("CRYPTO")).toBe(66);
    expect(count("STOCK")).toBe(91);
  });

  it("has unique symbols and a positive price on every asset", () => {
    expect(new Set(CATALOG.map((a) => a.symbol)).size).toBe(CATALOG.length);
    for (const asset of CATALOG) {
      expect(Number(asset.priceUsd), asset.symbol).toBeGreaterThan(0);
      expect(asset.symbol).toMatch(/^[A-Z0-9]+$/);
    }
  });

  it("uses the scale for each kind and includes the assets the deposit flow needs", () => {
    const by = Object.fromEntries(CATALOG.map((a) => [a.symbol, a]));
    expect(by.USD).toMatchObject({ kind: "FIAT", scale: 4, priceUsd: "1" });
    expect(by.BTC).toMatchObject({ kind: "CRYPTO", scale: 8 });
    expect(by.AAPL).toMatchObject({ kind: "STOCK", scale: 6, priceUsd: "345.71" });
    for (const symbol of ["ETH", "BTC", "USDT", "USDC", "XRP", "GBP", "EUR"]) expect(by[symbol], symbol).toBeDefined();
  });
});
