import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { assertAdmin } from "@/lib/ledger/guard";

export type AuditFilters = { actorId?: string; userId?: string; action?: string; from?: Date; to?: Date; page?: number };
export type AuditView = {
  id: string; createdAt: Date; action: string; actorName: string | null; userName: string | null; userId: string | null; meta: unknown;
};

const PAGE_SIZE = 50;

export async function listAudit(db: PrismaClient, actorId: string, filters: AuditFilters = {}) {
  await assertAdmin(db, actorId);
  const where: Prisma.AuditLogWhereInput = {
    ...(filters.actorId ? { actorId: filters.actorId } : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.from || filters.to ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } } : {}),
  };
  const total = await db.auditLog.count({ where });
  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const page = Math.min(Math.max(Math.floor(filters.page ?? 1), 1), pages);
  const logs = await db.auditLog.findMany({
    where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
  });
  const ids = [...new Set(logs.flatMap((l) => [l.actorId, l.userId].filter((x): x is string => !!x)))];
  const people = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const name = new Map(people.map((p) => [p.id, p.name]));
  const rows: AuditView[] = logs.map((l) => ({
    id: l.id, createdAt: l.createdAt, action: l.action, userId: l.userId, meta: l.meta,
    actorName: l.actorId ? (name.get(l.actorId) ?? null) : null,
    userName: l.userId ? (name.get(l.userId) ?? null) : null,
  }));
  return { rows, total, page, pages };
}
