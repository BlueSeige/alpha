"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { getAccountMode } from "@/lib/mode-server";
import { followIdea } from "@/lib/signals/follow";
import { purchaseSignal } from "@/lib/signals/purchase";
import { DIRECTION_LABEL } from "@/lib/trades/labels";
import { runUserAction } from "@/lib/user-action";

/** The user comes from the session and the mode from the active account cookie, never from the form. */
export async function purchaseSignalAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { purchase, replayed } = await purchaseSignal(prisma, {
      userId: user.id, mode: await getAccountMode(), planId: text(fd, "planId"), idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed ? `Purchase ${purchase.reference} was already made.` : `Signal purchased. It is active until ${purchase.endsAt.toISOString().slice(0, 10)}.`;
  });
}

export async function followIdeaAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { trade, replayed } = await followIdea(prisma, getFeed(), {
      userId: user.id, mode: await getAccountMode(), ideaId: text(fd, "ideaId"), stake: text(fd, "stake").trim(), idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed
      ? `Trade ${trade.reference} was already opened.`
      : `${DIRECTION_LABEL[trade.direction]} trade ${trade.reference} opened at ${trade.entryPrice.toFixed()} USD.`;
  });
}
