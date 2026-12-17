"use server";

import type { SupportThreadStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { text } from "@/lib/admin/form";
import { adminReply, setThreadStatus } from "@/lib/support";
import { runAdminAction } from "@/lib/admin/run-action";

export async function replySupportAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await adminReply(prisma, { actorId: admin.id, threadId: text(fd, "threadId"), body: text(fd, "body") });
    return "Reply sent";
  });
}

export async function setSupportStatusAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const status = text(fd, "status") as SupportThreadStatus;
    const result = await setThreadStatus(prisma, { actorId: admin.id, threadId: text(fd, "threadId"), status });
    return result.status === "CLOSED" ? "Conversation closed" : "Conversation reopened";
  });
}