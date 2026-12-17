import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { Plan, RestrictionKind, Role, TradeStatus, VerificationStatus } from "@/generated/prisma/enums";
import { assertNotTakeoverTarget, loadUser, parseOrThrow } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { sendMail, type Mail } from "@/lib/email";
import { requireReason } from "@/lib/ledger/admin";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { VERIFICATION_STATUSES } from "@/lib/roles";
import { serverFieldValidators as v } from "@/lib/validation/auth";

export type UserFilters = {
  search?: string;
  status?: RestrictionKind;
  verification?: VerificationStatus;
  role?: Role;
  sample?: boolean;
  page?: number;
  pageSize?: number;
};

export type UserRow = {
  id: string;
  name: string;
  email: string;
  country: string;
  role: Role;
  verificationStatus: VerificationStatus;
  isSample: boolean;
  createdAt: Date;
  suspended: boolean;
  withdrawalsLocked: boolean;
  tradingLocked: boolean;
  realValueUsd: string;
};

export async function listUsers(db: PrismaClient, actorId: string, filters: UserFilters = {}) {
  await assertAdmin(db, actorId);
  const pageSize = Math.min(Math.max(Math.floor(filters.pageSize ?? 25), 1), 100);
  // Prisma does not escape LIKE wildcards, so "%" or "_" would match every user. Search them literally.
  const search = filters.search?.trim().replace(/[\\%_]/g, "\\$&");
  const where: Prisma.UserWhereInput = {
    ...(search
      ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }] }
      : {}),
    ...(filters.verification ? { verificationStatus: filters.verification } : {}),
    ...(filters.role ? { role: filters.role } : {}),
    ...(filters.sample !== undefined ? { isSample: filters.sample } : {}),
    ...(filters.status ? { restrictions: { some: { kind: filters.status, liftedAt: null } } } : {}),
  };
  const total = await db.user.count({ where });
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(Math.floor(filters.page ?? 1), 1), pages);
  const users = await db.user.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: { restrictions: { where: { liftedAt: null }, select: { kind: true } } },
  });

  const values = new Map<string, string>();
  if (users.length > 0) {
    const rows = await db.$queryRaw<{ userId: string; total: string }[]>`
      SELECT t."userId" AS "userId", COALESCE(SUM(b."amount" * a."priceUsd"), 0)::text AS total
      FROM "TradingAccount" t
      JOIN "Balance" b ON b."accountId" = t."id"
      JOIN "Asset" a ON a."id" = b."assetId"
      WHERE t."mode" = 'REAL' AND t."userId" IN (${Prisma.join(users.map((u) => u.id))})
      GROUP BY t."userId"`;
    for (const row of rows) values.set(row.userId, new Prisma.Decimal(row.total).toFixed());
  }

  const out: UserRow[] = users.map((u) => {
    const kinds = new Set(u.restrictions.map((r) => r.kind));
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      country: u.country,
      role: u.role,
      verificationStatus: u.verificationStatus,
      isSample: u.isSample,
      createdAt: u.createdAt,
      suspended: kinds.has("SUSPENDED"),
      withdrawalsLocked: kinds.has("WITHDRAWALS_LOCKED"),
      tradingLocked: kinds.has("TRADING_LOCKED"),
      realValueUsd: values.get(u.id) ?? "0",
    };
  });
  return { rows: out, total, page, pages };
}

export type UserDetail = {
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  country: string;
  role: Role;
  verificationStatus: VerificationStatus;
  isSample: boolean;
  createdAt: Date;
  suspendedAt: Date | null;
  twoFactorEnabled: boolean;
  plan: Plan;
  planExpiresAt: Date | null;
  tradingProgress: number;
  recentTrades: { id: string; reference: string; status: TradeStatus; stake: string; pnl: string | null; openedAt: Date }[];
  restrictions: { kind: RestrictionKind; reason: string; createdAt: Date }[];
};

export async function getUserDetail(db: PrismaClient, actorId: string, userId: string): Promise<UserDetail> {
  await assertAdmin(db, actorId);
  const user = await db.user.findUnique({
    where: { id: userId },
    include: {
      restrictions: { where: { liftedAt: null }, orderBy: { createdAt: "asc" } },
      trades: { orderBy: { openedAt: "desc" }, take: 10, select: { id: true, reference: true, status: true, stake: true, pnl: true, openedAt: true } },
    },
  });
  if (!user) throw new NotFoundError("Unknown user");
  return {
    id: user.id,
    name: user.name,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    country: user.country,
    role: user.role,
    verificationStatus: user.verificationStatus,
    isSample: user.isSample,
    createdAt: user.createdAt,
    suspendedAt: user.suspendedAt,
    twoFactorEnabled: user.twoFactorEnabled === true,
    plan: user.plan,
    planExpiresAt: user.planExpiresAt,
    tradingProgress: user.tradingProgress,
    recentTrades: user.trades.map((t) => ({ ...t, stake: t.stake.toFixed(), pnl: t.pnl?.toFixed() ?? null })),
    restrictions: user.restrictions.map((r) => ({ kind: r.kind, reason: r.reason, createdAt: r.createdAt })),
  };
}

const profileSchema = z.object({ firstName: v.firstName, lastName: v.lastName, country: v.country, phone: v.phone });

export async function updateProfile(
  db: PrismaClient,
  input: { actorId: string; userId: string; firstName: string; lastName: string; country: string; phone: string },
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const next = parseOrThrow(profileSchema, input);
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    await tx.user.update({ where: { id: before.id }, data: { ...next, name: `${next.firstName} ${next.lastName}` } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "user.update",
      targetType: "User",
      targetId: before.id,
      userId: before.id,
      meta: {
        before: { firstName: before.firstName, lastName: before.lastName, country: before.country, phone: before.phone },
        after: next,
      },
    });
  });
}

export async function setVerification(
  db: PrismaClient,
  input: { actorId: string; userId: string; status: VerificationStatus; reason: string },
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  if (!(VERIFICATION_STATUSES as readonly string[]).includes(input.status)) throw new ValidationError("Unknown verification status");
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    await tx.user.update({ where: { id: before.id }, data: { verificationStatus: input.status } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "user.verification_set",
      targetType: "User",
      targetId: before.id,
      userId: before.id,
      meta: { from: before.verificationStatus, to: input.status, reason },
    });
  });
}

const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));

export async function changeEmail(
  db: PrismaClient,
  input: { actorId: string; userId: string; email: string },
  send: (mail: Mail) => Promise<void> = sendMail,
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const email = parseOrThrow(emailSchema, input.email);
  let oldEmail = "";
  try {
    await db.$transaction(async (tx) => {
      const before = await loadUser(tx, input.userId);
      assertNotTakeoverTarget(before, input.actorId);
      if (before.email === email) throw new ValidationError("That is already the user's email address");
      oldEmail = before.email;
      await tx.user.update({ where: { id: before.id }, data: { email } });
      await writeAudit(tx, {
        actorId: input.actorId,
        action: "user.email_change",
        targetType: "User",
        targetId: before.id,
        userId: before.id,
        meta: { from: before.email, to: email },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ValidationError("That email address is already in use");
    }
    throw error;
  }
  // The change is committed; a failed notice must not undo it.
  const notice = (to: string, text: string) =>
    send({ to, subject: "Your email address was changed", text }).catch((e) => console.error("[mail] could not send email-change notice", e));
  await Promise.all([
    notice(oldEmail, `The email address on your account was changed to ${email} by an administrator. If this was not expected, contact support.`),
    notice(email, `This address is now the email address on your account. If this was not expected, contact support.`),
  ]);
}
