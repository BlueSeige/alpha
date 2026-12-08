"use server";

import { keyOf } from "@/lib/admin/form";
import { cancelMyCard, requestCard, setMyCardFrozen } from "@/lib/cards";
import { prisma } from "@/lib/db";
import { runUserAction } from "@/lib/user-action";

/** The user comes from the session, never from the form. */
export async function requestCardAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { replayed } = await requestCard(prisma, { userId: user.id, idempotencyKey: keyOf(fd) ?? "" });
    return replayed ? "Your card request was already sent." : "Card requested. We will notify you when it is reviewed.";
  });
}

export async function freezeMyCardAction() {
  return runUserAction(async (user) => {
    await setMyCardFrozen(prisma, { userId: user.id, frozen: true });
    return "Card frozen.";
  });
}

export async function unfreezeMyCardAction() {
  return runUserAction(async (user) => {
    await setMyCardFrozen(prisma, { userId: user.id, frozen: false });
    return "Card unfrozen.";
  });
}

export async function cancelMyCardAction() {
  return runUserAction(async (user) => {
    await cancelMyCard(prisma, { userId: user.id });
    return "Card cancelled.";
  });
}
