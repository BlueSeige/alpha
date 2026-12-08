"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { adminSetCardFrozen, approveCard, declineCard } from "@/lib/cards";
import { prisma } from "@/lib/db";

export async function approveCardAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await approveCard(prisma, { actorId: admin.id, cardId: text(fd, "cardId") });
    return "Card approved";
  });
}

export async function declineCardAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await declineCard(prisma, { actorId: admin.id, cardId: text(fd, "cardId"), reason: text(fd, "reason") });
    return "Card request declined";
  });
}

export async function freezeCardAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await adminSetCardFrozen(prisma, { actorId: admin.id, cardId: text(fd, "cardId"), frozen: true, reason: text(fd, "reason") });
    return "Card frozen";
  });
}

export async function unfreezeCardAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await adminSetCardFrozen(prisma, { actorId: admin.id, cardId: text(fd, "cardId"), frozen: false, reason: text(fd, "reason") });
    return "Card unfrozen";
  });
}
