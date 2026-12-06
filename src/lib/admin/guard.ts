import type { z } from "zod";
import type { User } from "@/generated/prisma/client";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

export async function loadUser(db: Db, userId: string): Promise<User> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError("Unknown user");
  return user;
}

export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid input");
  return parsed.data;
}

/**
 * Changing an email or sending a reset link hands whoever controls the inbox the account.
 * So: no other administrator's account, and no sample user (which must never become able to sign in).
 */
export function assertNotTakeoverTarget(target: Pick<User, "id" | "role" | "isSample">, actorId: string): void {
  if (target.role === "ADMIN" && target.id !== actorId) {
    throw new ValidationError("Administrator accounts cannot be changed from the console");
  }
  if (target.isSample) throw new ValidationError("Sample users cannot be given a real email address or password");
}
