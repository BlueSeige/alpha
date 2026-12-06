"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { markAllRead, markPopupShown } from "@/lib/admin/notify";
import { requireUser } from "@/lib/session";

/** Always acts on the signed-in user. There is no way to name another user. */
export async function markNotificationsReadAction(): Promise<void> {
  const user = await requireUser();
  await markAllRead(prisma, user.id);
  revalidatePath("/", "layout");
}

export async function dismissPopupAction(id: string): Promise<void> {
  const user = await requireUser();
  await markPopupShown(prisma, user.id, String(id));
  revalidatePath("/", "layout");
}
