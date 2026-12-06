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
