"use server";

import { prisma } from "@/lib/db";
import { BILLS } from "@/lib/admin/billing";
import { text } from "@/lib/admin/form";
import { sendNotification, sendUserEmail } from "@/lib/admin/notify";
import { buildPdf } from "@/lib/admin/pdf";
import { runAdminAction } from "@/lib/admin/run-action";
import { ValidationError } from "@/lib/ledger/errors";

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

/** Sends a billing document: the chosen template becomes a formatted PDF attached to a notification. */
export async function sendBillingAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const key = text(fd, "bill");
    const bill = BILLS.find((entry) => entry.key === key);
    if (!bill) throw new ValidationError("Choose a billing document");
    const bytes = buildPdf(bill.name, bill.body);
    await sendNotification(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      title: `${bill.name} document`,
      body: `${bill.summary}. The document is attached to this notification.`,
      popup: false,
      attachment: { name: `${bill.key}-billing.pdf`, bytes },
    });
    return `${bill.name} billing sent`;
  });
}

/** Turns free text into a formatted one-page PDF and sends it as an attachment. */
export async function generatePdfAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const title = text(fd, "title").trim() || "Document";
    const body = text(fd, "body");
    const bytes = buildPdf(title, body);
    await sendNotification(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      title: title === "Document" ? "Your document" : title,
      body: "The document you requested is attached to this notification.",
      popup: false,
      attachment: { name: "document.pdf", bytes },
    });
    return "PDF generated and sent";
  });
}
