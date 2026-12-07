import { beforeEach, describe, expect, it } from "vitest";
import { INSTRUMENTS } from "../../../prisma/data/instruments";
import { seedCatalog } from "@/lib/catalog-seed";
import { seedInstruments } from "@/lib/markets/instrument-seed";
import { db, resetDb } from "@/test/db";

beforeEach(async () => {
  await resetDb();
  await seedCatalog(db);
});

describe("seedInstruments", () => {
  it("loads every instrument with its asset link, feed symbol and tradable flag", async () => {
    expect(await seedInstruments(db)).toBe(INSTRUMENTS.length);
    expect(await db.instrument.count()).toBe(INSTRUMENTS.length);
    const btc = await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" }, include: { asset: true } });
    expect(btc).toMatchObject({ category: "CRYPTO", feedSymbol: "BTCUSDT", tradable: true, enabled: true, price: null });
    expect(btc.asset?.symbol).toBe("BTC");
    expect(await db.instrument.findUniqueOrThrow({ where: { symbol: "AAPL" } })).toMatchObject({ category: "STOCK", tradable: false, feedSymbol: null });
    const eur = await db.instrument.findUniqueOrThrow({ where: { symbol: "EURUSD" }, include: { asset: true } });
    expect(eur.asset?.symbol).toBe("EUR");
    expect(await db.instrument.findUniqueOrThrow({ where: { symbol: "XAU" } })).toMatchObject({ assetId: null, tradable: true });
  });

  it("is idempotent and keeps an admin's enabled switch and the last price", async () => {
    await seedInstruments(db);
    await db.instrument.update({ where: { symbol: "ETH" }, data: { enabled: false, price: "2500", priceUpdatedAt: new Date() } });
    await seedInstruments(db);
    expect(await db.instrument.count()).toBe(INSTRUMENTS.length);
    const eth = await db.instrument.findUniqueOrThrow({ where: { symbol: "ETH" } });
    expect(eth.enabled).toBe(false);
    expect(eth.price?.toFixed()).toBe("2500");
  });

  it("makes an instrument that left the list untradable instead of deleting it", async () => {
    await seedInstruments(db);
    await seedInstruments(db, INSTRUMENTS.filter((i) => i.symbol !== "DOGE"));
    expect(await db.instrument.findUniqueOrThrow({ where: { symbol: "DOGE" } })).toMatchObject({ tradable: false });
    expect(await db.instrument.findUniqueOrThrow({ where: { symbol: "BTC" } })).toMatchObject({ tradable: true });
  });
});
