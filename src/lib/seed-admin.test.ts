import { describe, expect, it, vi } from "vitest";
import { verifyPassword } from "better-auth/crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { ensureAdmin } from "@/lib/seed-admin";

type FakeUser = { id: string; role: string } | null;

function fakeDb(existing: FakeUser) {
  const user = {
    findUnique: vi.fn(async () => existing),
    update: vi.fn(async () => ({})),
    create: vi.fn(async () => ({ id: "new-id" })),
  };
  return { db: { user } as unknown as PrismaClient, user };
}

describe("ensureAdmin", () => {
  it("creates an ADMIN with a hashed credential password when the email is new", async () => {
    const { db, user } = fakeDb(null);

    const result = await ensureAdmin(db, {
      email: "  Admin@Example.com ",
      password: "Admin-Pass-12345",
    });

    expect(result).toEqual({ created: true, email: "admin@example.com" });
    expect(user.create).toHaveBeenCalledTimes(1);
    type CreateArgs = {
      data: {
        id: string;
        email: string;
        role: string;
        verificationStatus: string;
        emailVerified: boolean;
        accounts: { create: { providerId: string; accountId: string; password: string } };
      };
    };
    const data = (user.create.mock.calls[0] as unknown as [CreateArgs])[0].data;
    expect(data.email).toBe("admin@example.com");
    expect(data.role).toBe("ADMIN");
    expect(data.verificationStatus).toBe("VERIFIED");
    expect(data.emailVerified).toBe(true);
    const account = data.accounts.create;
    expect(account.providerId).toBe("credential");
    expect(account.accountId).toBe(data.id);
    expect(account.password).not.toBe("Admin-Pass-12345");
    expect(await verifyPassword({ hash: account.password, password: "Admin-Pass-12345" })).toBe(true);
  });

  it("promotes an existing non-admin without touching their password", async () => {
    const { db, user } = fakeDb({ id: "u1", role: "USER" });

    const result = await ensureAdmin(db, { email: "a@example.com", password: "Admin-Pass-12345" });

    expect(result.created).toBe(false);
    expect(user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { role: "ADMIN" } });
    expect(user.create).not.toHaveBeenCalled();
  });

  it("does nothing when the admin already exists", async () => {
    const { db, user } = fakeDb({ id: "u1", role: "ADMIN" });

    const result = await ensureAdmin(db, { email: "a@example.com", password: "Admin-Pass-12345" });

    expect(result.created).toBe(false);
    expect(user.update).not.toHaveBeenCalled();
    expect(user.create).not.toHaveBeenCalled();
  });

  it("rejects a missing email or a password shorter than 8 characters", async () => {
    const { db } = fakeDb(null);
    await expect(ensureAdmin(db, { email: "not-an-email", password: "Admin-Pass-12345" })).rejects.toThrow(/email/i);
    await expect(ensureAdmin(db, { email: "a@example.com", password: "short" })).rejects.toThrow(/8 characters/);
  });
});
