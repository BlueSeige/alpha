import type { PrismaClient } from "@/generated/prisma/client";
import { loadUser } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { assertAdmin } from "@/lib/ledger/guard";

const WINDOW_MS = 30 * 60 * 1000;

/** Records that an admin started looking at a user's app. Repeated page loads in one sitting count once. */
export async function recordViewStart(db: PrismaClient, actorId: string, userId: string, now: Date = new Date()): Promise<void> {
  await assertAdmin(db, actorId);
  await loadUser(db, userId);
  const recent = await db.auditLog.findFirst({
    where: { actorId, userId, action: "view_as_user.start", createdAt: { gte: new Date(now.getTime() - WINDOW_MS) } },
    select: { id: true },
  });
  if (recent) return;
  await writeAudit(db, { actorId, action: "view_as_user.start", targetType: "User", targetId: userId, userId });
}
