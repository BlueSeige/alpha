"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { closeIdea, publishIdea, saveSignalPlan } from "@/lib/signals/admin";

export async function saveSignalPlanAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const id = text(fd, "id").trim() || undefined;
    await saveSignalPlan(prisma, {
      actorId: admin.id, id, name: text(fd, "name"), description: text(fd, "description"), priceUsd: text(fd, "priceUsd"),
      durationDays: text(fd, "durationDays"), strength: text(fd, "strength"), enabled: text(fd, "enabled") === "on",
    });
    return id ? "Signal saved" : "Signal added";
  });
}

export async function publishIdeaAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const targets = text(fd, "useTargets") === "on";
    await publishIdea(prisma, {
      actorId: admin.id, planId: text(fd, "planId"), symbol: text(fd, "symbol"), direction: text(fd, "direction"),
      leverage: text(fd, "leverage"), durationSeconds: text(fd, "durationSeconds"),
      takeProfit: targets ? text(fd, "takeProfit") : undefined, stopLoss: targets ? text(fd, "stopLoss") : undefined,
      note: text(fd, "note"), activeHours: text(fd, "activeHours"),
    });
    return "Trade idea published";
  });
}

export async function closeIdeaAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await closeIdea(prisma, { actorId: admin.id, ideaId: text(fd, "ideaId") });
    return "Trade idea closed";
  });
}
