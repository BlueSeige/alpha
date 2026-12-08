"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { recordCopyResult } from "@/lib/earn/copy";
import { closePositionEarly, saveEarnProduct } from "@/lib/earn/admin";

export async function saveEarnProductAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const id = text(fd, "id").trim() || undefined;
    const kind = text(fd, "kind");
    await saveEarnProduct(prisma, {
      actorId: admin.id, id, kind, name: text(fd, "name"), description: text(fd, "description"), assetSymbol: text(fd, "assetSymbol"),
      roiPct: text(fd, "roiPct"), termDays: kind === "COPY" ? "" : text(fd, "termDays"), cycle: text(fd, "cycle"), minAmount: text(fd, "minAmount"),
      maxAmount: text(fd, "maxAmount"), enabled: text(fd, "enabled") === "on", sortOrder: text(fd, "sortOrder"),
      hashrateGhsPerUnit: text(fd, "hashrateGhsPerUnit"), strategy: text(fd, "strategy"), location: text(fd, "location"), totalUnits: text(fd, "totalUnits"), imageKey: text(fd, "imageKey"),
      profile: kind === "COPY"
        ? {
            handle: text(fd, "handle"), followers: text(fd, "followers"), winRatePct: text(fd, "winRatePct"), profitSharePct: text(fd, "profitSharePct"),
            wins: text(fd, "wins"), losses: text(fd, "losses"), trades: text(fd, "trades"),
          }
        : undefined,
    });
    return id ? "Product saved" : "Product added";
  });
}

export async function closePositionEarlyAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await closePositionEarly(prisma, { actorId: admin.id, positionId: text(fd, "positionId"), reason: text(fd, "reason") });
    return "Position closed and the principal returned";
  });
}

export async function recordCopyResultAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await recordCopyResult(prisma, { actorId: admin.id, productId: text(fd, "productId"), percent: text(fd, "percent"), reason: text(fd, "reason") });
    return "Result recorded";
  });
}
