import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { PrismaClient } from "@/generated/prisma/client";

export type EnsureAdminInput = { email: string; password: string };
export type EnsureAdminResult = { created: boolean; email: string };

/**
 * Idempotently makes sure an ADMIN exists for `email`.
 * - Missing user: create it with a credential (email + password) account.
 * - Existing user: make sure the role is ADMIN; never touch the password.
 */
export async function ensureAdmin(
  db: PrismaClient,
  input: EnsureAdminInput,
): Promise<EnsureAdminResult> {
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@")) {
    throw new Error("ADMIN_EMAIL must be a valid email address");
  }
  if (input.password.length < 8) {
    throw new Error("ADMIN_PASSWORD must be at least 8 characters");
  }

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role !== "ADMIN") {
      await db.user.update({ where: { id: existing.id }, data: { role: "ADMIN" } });
    }
    return { created: false, email };
  }

  const id = randomUUID();
  await db.user.create({
    data: {
      id,
      email,
      name: "Platform Admin",
      firstName: "Platform",
      lastName: "Admin",
      country: "US",
      phone: "+12025550100",
      emailVerified: true,
      role: "ADMIN",
      verificationStatus: "VERIFIED",
      accounts: {
        create: {
          id: randomUUID(),
          accountId: id,
          providerId: "credential",
          password: await hashPassword(input.password),
        },
      },
    },
  });
  return { created: true, email };
}
