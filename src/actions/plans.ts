"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { subscribe } from "@/lib/plans/subscribe";
import { runUserAction } from "@/lib/user-action";

/** The user comes from the session; the price comes from the plan row, never from the form. */
export async function subscribeAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { subscription, replayed } = await subscribe(prisma, {
      userId: user.id,
      plan: text(fd, "plan"),
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed
      ? `Subscription ${subscription.reference} was already made.`
      : `Subscribed. Your plan is active until ${subscription.endsAt.toISOString().slice(0, 10)}.`;
  });
}
