import { randomUUID } from "node:crypto";
import { ensureTradingAccounts } from "@/lib/accounts";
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
