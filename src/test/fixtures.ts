import { randomUUID } from "node:crypto";
import { ensureTradingAccounts } from "@/lib/accounts";
import { runPosting } from "@/lib/ledger/post";
import { db } from "@/test/db";

export async function seedTestAssets() {
  await db.asset.createMany({
    data: [
      { symbol: "USD", name: "United States Dollar", kind: "FIAT", scale: 4, priceUsd: "1" },
      { symbol: "BTC", name: "Bitcoin", kind: "CRYPTO", scale: 8, priceUsd: "45000" },
      { symbol: "ETH", name: "Ethereum", kind: "CRYPTO", scale: 8, priceUsd: "1500" },
      { symbol: "USDT", name: "Tether", kind: "CRYPTO", scale: 8, priceUsd: "1" },
      { symbol: "USDC", name: "USD Coin", kind: "CRYPTO", scale: 8, priceUsd: "1" },
      { symbol: "AAPL", name: "Apple", kind: "STOCK", scale: 6, priceUsd: "300" },
    ],
  });
}

export async function createUser(role: "USER" | "ADMIN" = "USER") {
  const id = randomUUID();
  const user = await db.user.create({
    data: {
      id, name: "Test User", email: `${id}@example.com`, firstName: "Test", lastName: "User",
      country: "GB", phone: "+442071234567", role,
    },
  });
  const accountIds = await ensureTradingAccounts(db, id);
  return { user, accountIds };
}

/** BTC, ETH, EURUSD (no linked asset), XAU and the AAPL stock (house-priced, tradable). Needs seedTestAssets first and a resetDb between calls. */
export async function seedTestInstruments() {
  const assets = await db.asset.findMany({ where: { symbol: { in: ["BTC", "ETH", "AAPL"] } } });
  const id = (symbol: string) => assets.find((asset) => asset.symbol === symbol)?.id ?? null;
  await db.instrument.createMany({
    data: [
      { symbol: "BTC", name: "Bitcoin", category: "CRYPTO", assetId: id("BTC"), feedSymbol: "BTCUSDT", tradable: true, sortOrder: 0 },
      { symbol: "ETH", name: "Ethereum", category: "CRYPTO", assetId: id("ETH"), feedSymbol: "ETHUSDT", tradable: true, sortOrder: 1 },
      { symbol: "EURUSD", name: "Euro / US Dollar", category: "FOREX", feedSymbol: "EURUSDT", tradable: true, sortOrder: 2 },
      { symbol: "XAU", name: "Gold", category: "COMMODITY", feedSymbol: "PAXGUSDT", tradable: true, sortOrder: 3 },
      { symbol: "AAPL", name: "Apple", category: "STOCK", assetId: id("AAPL"), tradable: true, sortOrder: 4 },
    ],
  });
}

/** Puts money into an account's available balance, as a ledger posting. */
export async function fund(accountId: string, symbol: string, amount: string) {
  await runPosting(db, { legs: [{ accountId, symbol, bucket: "AVAILABLE", amount }], type: "ADMIN_ADJUSTMENT", reason: "test funding" });
}
