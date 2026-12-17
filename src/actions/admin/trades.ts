"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { addTradeProfit, closeTradeAtLivePrice, closeTradeAtPrice, closeTradeWithResult, fixTrade } from "@/lib/trades/admin";

/** Adds a profit to an open trade without closing it; the trade keeps running. */
export async function addTradeProfitAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference, profit } = await addTradeProfit(prisma, {
      actorId: admin.id, tradeId: text(fd, "tradeId"), amount: text(fd, "amount").trim(), reason: text(fd, "reason"),
    });
    return `Trade ${reference} got a profit of ${profit} USD`;
  });
}

/** Corrects the recorded result of one of the user's trades. An open trade keeps running with the corrected result. */
export async function fixTradeAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference, pnl } = await fixTrade(prisma, {
      actorId: admin.id, tradeId: text(fd, "tradeId"), pnl: text(fd, "pnl").trim(), reason: text(fd, "reason"),
    });
    return `Trade ${reference} corrected to ${pnl} USD`;
  });
}

/** Closes any open trade, on any account, at a price the admin enters. */
export async function closeTradeAtPriceAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await closeTradeAtPrice(prisma, {
      actorId: admin.id, tradeId: text(fd, "tradeId"), price: text(fd, "price").trim(), reason: text(fd, "reason"),
    });
    return `Trade ${reference} closed at ${text(fd, "price").trim()} USD`;
  });
}

export async function closeTradeAtLiveAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await closeTradeAtLivePrice(prisma, getFeed(), { actorId: admin.id, tradeId: text(fd, "tradeId") });
    return `Trade ${reference} closed at the live price`;
  });
}

/** Closes any open trade, on any account, with the result the admin enters. */
export async function closeTradeWithResultAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await closeTradeWithResult(prisma, {
      actorId: admin.id, tradeId: text(fd, "tradeId"), pnl: text(fd, "pnl"), reason: text(fd, "reason"),
    });
    return `Trade ${reference} closed with a result`;
  });
}
