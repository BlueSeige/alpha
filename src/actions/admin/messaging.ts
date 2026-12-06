"use server";

import { prisma } from "@/lib/db";
import { text } from "@/lib/admin/form";
import { sendNotification, sendUserEmail } from "@/lib/admin/notify";
import { runAdminAction } from "@/lib/admin/run-action";

export async function sendNotificationAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const popup = text(fd, "popup") === "1";
    await sendNotification(prisma, { actorId: admin.id, userId: text(fd, "userId"), title: text(fd, "title"), body: text(fd, "body"), popup });
    return popup ? "Pop-up sent" : "Notification sent";
  });
}

export async function sendEmailAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await sendUserEmail(prisma, { actorId: admin.id, userId: text(fd, "userId"), subject: text(fd, "subject"), body: text(fd, "body") });
    return "Email sent";
  });
}
