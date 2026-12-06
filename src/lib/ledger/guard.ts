import { NotAdminError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

/** Looks the actor up fresh: a role passed in by the caller is never trusted. */
export async function assertAdmin(db: Db, actorId: string): Promise<void> {
  const user = await db.user.findUnique({ where: { id: actorId }, select: { role: true } });
  if (!user || user.role !== "ADMIN") throw new NotAdminError();
}
