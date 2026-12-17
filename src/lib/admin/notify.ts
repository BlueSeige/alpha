import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { assertNotTakeoverTarget, loadUser, parseOrThrow } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { sendMail, type Mail } from "@/lib/email";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { isAdmin } from "@/lib/roles";
import type { Db } from "@/lib/ledger/types";

const notificationSchema = z.object({
  title: z.string().trim().min(1, "A title is required").max(100, "The title is too long (maximum 100 characters)"),
  body: z.string().trim().min(1, "A message is required").max(2000, "The message is too long (maximum 2000 characters)"),
  popup: z.boolean(),
});

export type NotificationAttachment = { name: string; bytes: Uint8Array };

export async function sendNotification(
  db: PrismaClient,
  input: { actorId: string; userId: string; title: string; body: string; popup: boolean; attachment?: NotificationAttachment | null },
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const data = parseOrThrow(notificationSchema, input);
  await db.$transaction(async (tx) => {
    const target = await loadUser(tx, input.userId);
    const row = await tx.notification.create({
      data: {
        userId: target.id,
        createdBy: input.actorId,
        ...data,
        ...(input.attachment ? { attachmentName: input.attachment.name, attachment: Buffer.from(input.attachment.bytes) } : {}),
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "notification.send",
      targetType: "Notification",
      targetId: row.id,
      userId: target.id,
      meta: { title: data.title, popup: data.popup, attachment: input.attachment?.name ?? null },
    });
  });
}

export async function listNotifications(db: Db, userId: string, cursor?: string) {
  const limit = 25;
  const rows = await db.notification.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor } } : {}),
  });
  const page = rows.slice(0, limit);
  return {
    rows: page.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      createdAt: n.createdAt,
      read: n.readAt !== null,
      attachmentName: n.attachmentName,
    })),
    nextCursor: rows.length > limit ? rows[limit].id : null,
  };
}

export const unreadCount = (db: Db, userId: string) => db.notification.count({ where: { userId, readAt: null } });

export async function markAllRead(db: Db, userId: string): Promise<void> {
  await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
}

export async function nextPopup(db: Db, userId: string) {
  const row = await db.notification.findFirst({ where: { userId, popup: true, shownAt: null }, orderBy: { createdAt: "asc" } });
  return row ? { id: row.id, title: row.title, body: row.body } : null;
}

/** Scoped to the user, so a crafted id for someone else's pop-up does nothing. */
export async function markPopupShown(db: Db, userId: string, id: string): Promise<void> {
  await db.notification.updateMany({ where: { id, userId, shownAt: null }, data: { shownAt: new Date(), readAt: new Date() } });
}

export type NotificationAttachmentFile = { name: string; bytes: Uint8Array };

/** The attachment of one notification, for its owner or an admin. Everything the console attaches is a PDF. */
export async function readNotificationAttachment(db: Db, viewerId: string, notificationId: string): Promise<NotificationAttachmentFile> {
  const viewer = await db.user.findUnique({ where: { id: viewerId }, select: { role: true } });
  const row = await db.notification.findUnique({ where: { id: notificationId } });
  if (!row || (!isAdmin(viewer?.role) && row.userId !== viewerId)) throw new NotFoundError("Unknown notification");
  if (!row.attachment || !row.attachmentName) throw new NotFoundError("This notification has no attachment");
  return { name: row.attachmentName, bytes: new Uint8Array(row.attachment) };
}

const emailSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(1, "A subject is required")
    .max(150, "The subject is too long (maximum 150 characters)")
    .refine((s) => !/[\r\n]/.test(s), "The subject cannot contain line breaks"),
  body: z.string().trim().min(1, "A message is required").max(10_000, "The message is too long (maximum 10,000 characters)"),
});

export async function sendUserEmail(
  db: PrismaClient,
  input: { actorId: string; userId: string; subject: string; body: string },
  send: (mail: Mail) => Promise<void> = sendMail,
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const { subject, body } = parseOrThrow(emailSchema, input);
  const target = await loadUser(db, input.userId);
  try {
    await send({ to: target.email, subject, text: body });
  } catch (error) {
    console.error("[mail] admin email failed", error);
    throw new ValidationError("Could not send the email. Nothing was recorded as sent.");
  }
  await writeAudit(db, { actorId: input.actorId, action: "email.send", targetType: "User", targetId: target.id, userId: target.id, meta: { subject } });
}

export async function sendPasswordReset(
  db: PrismaClient,
  input: { actorId: string; userId: string },
  request: (email: string) => Promise<unknown> = (email) =>
    auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password/confirm" } }),
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const target = await loadUser(db, input.userId);
  assertNotTakeoverTarget(target, input.actorId);
  await request(target.email);
  await writeAudit(db, { actorId: input.actorId, action: "user.reset_password_sent", targetType: "User", targetId: target.id, userId: target.id });
}
