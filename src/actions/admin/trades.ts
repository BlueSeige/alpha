"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { closeTradeAtPrice } from "@/lib/trades/admin";

/** Simulation mode only (the domain function refuses otherwise): closes any open trade at a price the admin enters. */
export async function closeTradeAtPriceAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await closeTradeAtPrice(prisma, {
      actorId: admin.id, tradeId: text(fd, "tradeId"), price: text(fd, "price").trim(), reason: text(fd, "reason"),
    });
    return `Trade ${reference} closed at ${text(fd, "price").trim()} USD`;
  });
}
