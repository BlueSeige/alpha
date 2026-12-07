"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { closeTradeAtLivePrice, closeTradeAtPrice, closeTradeWithResult } from "@/lib/trades/admin";

/** Simulation mode only (the domain function refuses otherwise): closes any open trade at a price the admin enters. */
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

/** The domain function refuses a REAL-account trade while Simulation mode is off, so a crafted post cannot set a result there. */
export async function closeTradeWithResultAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await closeTradeWithResult(prisma, {
      actorId: admin.id, tradeId: text(fd, "tradeId"), pnl: text(fd, "pnl"), reason: text(fd, "reason"),
    });
    return `Trade ${reference} closed with a simulated result`;
  });
}
