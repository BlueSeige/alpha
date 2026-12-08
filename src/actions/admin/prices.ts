"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { getMarketFeed } from "@/lib/markets/feed";
import { loadMarketPrices, setInstrumentPrice, setStockPrice } from "@/lib/markets/admin-prices";

/** Simulation mode: sets one instrument's price. The domain function refuses when the switch is off. */
export async function setInstrumentPriceAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const write = await setInstrumentPrice(prisma, {
      actorId: admin.id,
      symbol: text(fd, "symbol"),
      price: text(fd, "price").trim(),
      reason: text(fd, "reason"),
    });
    const closed = write.closed.length;
    return `${write.symbol} set to ${write.newPrice} USD.${closed > 0 ? ` ${closed} ${closed === 1 ? "trade" : "trades"} closed.` : ""}`;
  });
}

/** The one place Simulation mode reads the market feed, and only when an admin asks for it. */
export async function loadMarketPricesAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const result = await loadMarketPrices(prisma, getMarketFeed(), { actorId: admin.id, reason: text(fd, "reason") });
    const missing = result.missing.length > 0 ? ` No market price for ${result.missing.join(", ")}.` : "";
    return `Loaded ${result.updated} ${result.updated === 1 ? "price" : "prices"}, ${result.unchanged} unchanged.${missing}`;
  });
}

/** Simulation mode: sets a stock's indicative price. The domain function refuses when the switch is off. */
export async function setStockPriceAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const write = await setStockPrice(prisma, {
      actorId: admin.id,
      symbol: text(fd, "symbol"),
      price: text(fd, "price").trim(),
      reason: text(fd, "reason"),
    });
    return `${write.symbol} set to ${write.newPrice} USD.`;
  });
}
