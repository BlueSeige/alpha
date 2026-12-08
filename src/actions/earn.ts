"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { EARN_KIND_INFO } from "@/lib/earn/labels";
import { stopCopy } from "@/lib/earn/copy";
import { openPosition } from "@/lib/earn/open";
import { getAccountMode } from "@/lib/mode-server";
import { runUserAction } from "@/lib/user-action";

/** The user comes from the session and the mode from the active account cookie, never from the form. */
export async function openPositionAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { position, replayed } = await openPosition(prisma, {
      userId: user.id, mode: await getAccountMode(), productId: text(fd, "productId"), amount: text(fd, "amount"), units: text(fd, "units"), idempotencyKey: keyOf(fd) ?? "",
    });
    const noun = EARN_KIND_INFO[position.kind].noun;
    return replayed
      ? `Your ${noun} ${position.reference} was already opened.`
      : `Your ${noun} ${position.reference} is open${position.maturesAt ? ` until ${position.maturesAt.toISOString().slice(0, 10)}` : ""}.`;
  });
}

/** Stops a copy: the platform works out the payout; nothing but the position id comes from the form. */
export async function stopCopyAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { payout } = await stopCopy(prisma, { userId: user.id, positionId: text(fd, "positionId") });
    return `Copying stopped. ${payout} USD was returned to your available balance.`;
  });
}
