import type { PrismaClient } from "@/generated/prisma/client";
import type { SupportThreadStatus } from "@/generated/prisma/enums";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";

export const MAX_MESSAGE = 2000;

export function requireBody(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) throw new ValidationError("A message is required");
  if (trimmed.length > MAX_MESSAGE) throw new ValidationError(`The message is too long (maximum ${MAX_MESSAGE} characters)`);
  return trimmed;
}

/** The user's open thread, or a fresh one. A user never accumulates threads while the old one is open. */
export async function sendUserMessage(
  db: PrismaClient,
  input: { userId: string; body: string; now?: Date },
): Promise<{ threadId: string; isNewThread: boolean }> {
  const body = requireBody(input.body);
  const at = input.now ?? new Date();
  const existing = await db.supportThread.findFirst({ where: { userId: input.userId, status: "OPEN" }, orderBy: { updatedAt: "desc" } });
  if (existing) {
    await db.supportMessage.create({ data: { threadId: existing.id, fromAdmin: false, body, createdAt: at } });
    await db.supportThread.update({ where: { id: existing.id }, data: { updatedAt: at } });
    return { threadId: existing.id, isNewThread: false };
  }
  const thread = await db.supportThread.create({ data: { userId: input.userId, createdAt: at, updatedAt: at } });
  await db.supportMessage.create({ data: { threadId: thread.id, fromAdmin: false, body, createdAt: at } });
  return { threadId: thread.id, isNewThread: true };
}

export async function adminReply(
  db: PrismaClient,
  input: { actorId: string; threadId: string; body: string; now?: Date },
): Promise<{ body: string }> {
  await assertAdmin(db, input.actorId);
  const body = requireBody(input.body);
  const at = input.now ?? new Date();
  const thread = await db.supportThread.findUnique({ where: { id: input.threadId } });
  if (!thread) throw new ValidationError("Unknown conversation");
  await db.supportMessage.create({ data: { threadId: thread.id, fromAdmin: true, body, createdAt: at } });
  await db.supportThread.update({ where: { id: thread.id }, data: { updatedAt: at } });
  return { body };
}

export async function setThreadStatus(
  db: PrismaClient,
  input: { actorId: string; threadId: string; status: SupportThreadStatus; now?: Date },
): Promise<{ status: SupportThreadStatus }> {
  await assertAdmin(db, input.actorId);
  if (!["OPEN", "CLOSED"].includes(input.status)) throw new ValidationError("Choose open or closed");
  const thread = await db.supportThread.findUnique({ where: { id: input.threadId } });
  if (!thread) throw new ValidationError("Unknown conversation");
  await db.supportThread.update({ where: { id: thread.id }, data: { status: input.status, updatedAt: input.now ?? new Date() } });
  return { status: input.status };
}

export type SupportMessageView = { id: string; fromAdmin: boolean; body: string; createdAt: Date };
export type SupportThreadView = {
  id: string; status: SupportThreadStatus; createdAt: Date; updatedAt: Date;
  user: { id: string; name: string; email: string };
  needsReply: boolean; messages: SupportMessageView[];
};

function toView(thread: {
  id: string; status: SupportThreadStatus; createdAt: Date; updatedAt: Date;
  user: { id: string; name: string; email: string }; messages: SupportMessageView[];
}): SupportThreadView {
  const last = thread.messages.at(-1);
  return { ...thread, needsReply: thread.status === "OPEN" && last !== undefined && !last.fromAdmin };
}

/** Admin inbox: newest activity first, each thread with its full conversation. */
export async function listThreads(db: PrismaClient, actorId: string): Promise<SupportThreadView[]> {
  await assertAdmin(db, actorId);
  const threads = await db.supportThread.findMany({
    orderBy: { updatedAt: "desc" },
    include: { user: { select: { id: true, name: true, email: true } }, messages: { orderBy: { createdAt: "asc" } } },
    take: 100,
  });
  return threads.map(toView);
}

export async function getThread(db: PrismaClient, actorId: string, threadId: string): Promise<SupportThreadView> {
  await assertAdmin(db, actorId);
  const thread = await db.supportThread.findUnique({
    where: { id: threadId },
    include: { user: { select: { id: true, name: true, email: true } }, messages: { orderBy: { createdAt: "asc" } } },
  });
  if (!thread) throw new ValidationError("Unknown conversation");
  return toView(thread);
}

/** The signed-in user's own conversations, newest first. */
export async function myThreads(db: PrismaClient, userId: string): Promise<SupportThreadView[]> {
  const threads = await db.supportThread.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    include: { user: { select: { id: true, name: true, email: true } }, messages: { orderBy: { createdAt: "asc" } } },
  });
  return threads.map(toView);
}

/** Badge for the console tab: open conversations whose last word is the user's. */
export async function openThreadCount(db: PrismaClient, actorId: string): Promise<number> {
  await assertAdmin(db, actorId);
  const threads = await db.supportThread.findMany({
    where: { status: "OPEN" },
    include: { messages: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  return threads.filter((thread) => !thread.messages[0]?.fromAdmin).length;
}