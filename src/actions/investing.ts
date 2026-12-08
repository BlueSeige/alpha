"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { buyStock, sellStock } from "@/lib/investing/stocks";
import { getAccountMode } from "@/lib/mode-server";
import { runUserAction } from "@/lib/user-action";

/** The user comes from the session and the mode from the active account cookie, never from the form. */
export async function buyStockAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { swap, replayed } = await buyStock(prisma, {
      userId: user.id, mode: await getAccountMode(), symbol: text(fd, "symbol"), usdAmount: text(fd, "usdAmount"), idempotencyKey: keyOf(fd) ?? "",
    });
    const symbol = text(fd, "symbol").trim().toUpperCase();
    return replayed ? "This purchase was already made." : `Bought ${swap.toAmount.toFixed()} ${symbol}.`;
  });
}

export async function sellStockAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { swap, replayed } = await sellStock(prisma, {
      userId: user.id, mode: await getAccountMode(), symbol: text(fd, "symbol"), quantity: text(fd, "quantity"), idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed ? "This sale was already made." : `Sold for ${swap.toAmount.toFixed()} USD.`;
  });
}
