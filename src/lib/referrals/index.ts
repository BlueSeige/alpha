import { randomInt } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { Plan } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { Dec, ZERO, dec } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import { effectivePlan } from "@/lib/plans/rules";

export const COMMISSION_KEY = "referral.commissionPct";
export const DEFAULT_COMMISSION_PCT = "10";
export const NOTHING_TO_CLAIM = "Nothing to claim";

const CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const CODE_LENGTH = 8;
const TX = { maxWait: 10_000, timeout: 20_000 };
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

/** The user's referral code, created on first use (8 characters, A-Z and 0-9). Safe to call concurrently. */
export async function ensureReferralCode(db: PrismaClient, userId: string): Promise<string> {
  const existing = await db.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
  if (!existing) throw new ValidationError("Unknown user");
  if (existing.referralCode) return existing.referralCode;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      // Matching nothing means a simultaneous request already set it; either way the code is read back below.
      await db.user.updateMany({ where: { id: userId, referralCode: null }, data: { referralCode: newCode() } });
      break;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error; // another user has this code: draw again
    }
  }
  const row = await db.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
  if (!row?.referralCode) throw new ValidationError("Could not create a referral code. Please try again");
  return row.referralCode;
}

/**
 * Links a new user to the referrer whose code they typed at sign-up (case-insensitive). An unknown code, the user's own code
 * and a user who already has a referrer are ignored. Returns the referrer id, or null.
 */
export async function attachReferrer(db: Db, userId: string): Promise<string | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { referredByCode: true, referredById: true } });
  const code = user?.referredByCode?.trim().toUpperCase();
  if (!user || !code || user.referredById) return null;
  const referrer = await db.user.findUnique({ where: { referralCode: code }, select: { id: true } });
  if (!referrer || referrer.id === userId) return null;
  const linked = await db.user.updateMany({ where: { id: userId, referredById: null }, data: { referredById: referrer.id } });
  return linked.count === 1 ? referrer.id : null;
}

/** For the sign-up hook: a failure is logged and never stops the sign-up. */
export async function attachReferrerSafely(db: Db, userId: string): Promise<void> {
  try {
    await attachReferrer(db, userId);
  } catch (error) {
    console.error("[referrals] could not attach the referrer", error);
  }
}

/** The commission percentage an administrator has set (default 10). */
export async function commissionPct(db: Db): Promise<Prisma.Decimal> {
  const row = await db.platformSetting.findUnique({ where: { key: COMMISSION_KEY } });
  const value = dec(row?.value ?? DEFAULT_COMMISSION_PCT);
  return value.isFinite() && value.gte(0) ? value : dec(DEFAULT_COMMISSION_PCT);
}

/** floor(price × pct ÷ 100, 2 decimals). */
export function commissionOf(price: Prisma.Decimal | string, pct: Prisma.Decimal | string): Prisma.Decimal {
  return dec(price).times(dec(pct)).div(100).toDecimalPlaces(2, Dec.ROUND_DOWN);
}

/**
 * Accrues the referrer's commission for one paid subscription, in the subscription's own transaction. Level 1 only, paid out of
 * revenue only (nothing is posted until the referrer claims). One commission per subscription (unique subscriptionId).
 */
export async function accrueReferralCommission(
  tx: Prisma.TransactionClient,
  input: { refereeId: string; subscriptionId: string; priceUsd: Prisma.Decimal },
): Promise<void> {
  const referee = await tx.user.findUnique({ where: { id: input.refereeId }, select: { referredById: true } });
  if (!referee?.referredById) return;
  const pct = await commissionPct(tx);
  const amount = commissionOf(input.priceUsd, pct);
  if (!amount.gt(0)) return;
  await tx.referralCommission.create({
    data: {
      referrerId: referee.referredById,
      refereeId: input.refereeId,
      subscriptionId: input.subscriptionId,
      ratePct: pct,
      amountUsd: amount,
    },
  });
}

/** A first letter, three stars and the last initial: enough for the referrer to recognise a friend, not to identify a stranger. */
export function maskName(firstName: string, lastName: string): string {
  const first = Array.from(firstName.trim())[0]?.toUpperCase() ?? "";
  const last = Array.from(lastName.trim())[0]?.toUpperCase() ?? "";
  if (!first && !last) return "Member";
  return `${first}***${last ? ` ${last}.` : ""}`;
}

export type ReferralRow = { id: string; name: string; joinedAt: Date; plan: Plan; referredCount: number };
export type ReferralsView = {
  code: string;
  balanceUsd: string;
  claimedUsd: string;
  invited: number;
  referrals: ReferralRow[];
};

const LIST_LIMIT = 100;

/**
 * What the referral panel shows. The search matches the friend's real first or last name but only the masked name is returned.
 * `now` decides which plan a friend currently has (an ended plan reads as Starter).
 */
export async function loadReferrals(db: PrismaClient, userId: string, search?: string, now: Date = new Date()): Promise<ReferralsView> {
  const code = await ensureReferralCode(db, userId);
  const q = search?.trim().slice(0, 40);
  const [unclaimed, claimed, invited, friends] = await Promise.all([
    db.referralCommission.aggregate({ where: { referrerId: userId, claimId: null }, _sum: { amountUsd: true } }),
    db.referralClaim.aggregate({ where: { userId }, _sum: { amountUsd: true } }),
    db.user.count({ where: { referredById: userId } }),
    db.user.findMany({
      where: {
        referredById: userId,
        ...(q ? { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: LIST_LIMIT,
      select: { id: true, firstName: true, lastName: true, createdAt: true, plan: true, planExpiresAt: true, _count: { select: { referrals: true } } },
    }),
  ]);
  return {
    code,
    balanceUsd: (unclaimed._sum.amountUsd ?? ZERO).toFixed(),
    claimedUsd: (claimed._sum.amountUsd ?? ZERO).toFixed(),
    invited,
    referrals: friends.map((friend) => ({
      id: friend.id,
      name: maskName(friend.firstName, friend.lastName),
      joinedAt: friend.createdAt,
      plan: effectivePlan(friend.plan, friend.planExpiresAt, now),
      referredCount: friend._count.referrals,
    })),
  };
}

/**
 * Moves the referrer's whole unclaimed balance to their REAL USD. The unclaimed rows are locked FOR UPDATE, so of two simultaneous
 * claims the second sees nothing left and gets "Nothing to claim"; the posting key `referral-claim:<claimId>` is unique to the claim.
 */
export async function claimReferralRewards(db: PrismaClient, input: { userId: string }): Promise<{ claimId: string; amountUsd: string }> {
  const accountId = (await ensureTradingAccounts(db, input.userId)).REAL;
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; amountUsd: Prisma.Decimal }[]>`
      SELECT "id", "amountUsd" FROM "ReferralCommission"
      WHERE "referrerId" = ${input.userId} AND "claimId" IS NULL
      ORDER BY "createdAt", "id" FOR UPDATE`;
    if (rows.length === 0) throw new ValidationError(NOTHING_TO_CLAIM);
    const total = rows.reduce((sum, row) => sum.plus(dec(row.amountUsd)), ZERO);
    if (!total.gt(0)) throw new ValidationError(NOTHING_TO_CLAIM);

    const claim = await tx.referralClaim.create({ data: { userId: input.userId, amountUsd: total } });
    const stamped = await tx.referralCommission.updateMany({
      where: { id: { in: rows.map((row) => row.id) }, claimId: null },
      data: { claimId: claim.id },
    });
    if (stamped.count !== rows.length) throw new ValidationError(NOTHING_TO_CLAIM);
    await post(tx, {
      legs: [{ accountId, symbol: "USD", bucket: "AVAILABLE", amount: total }],
      type: "REFERRAL_COMMISSION",
      actorId: input.userId,
      reason: "Referral rewards claimed",
      reference: `REF-${claim.id}`,
      idempotencyKey: `referral-claim:${claim.id}`,
    });
    await writeAudit(tx, {
      actorId: input.userId,
      action: "referral.claim",
      targetType: "ReferralClaim",
      targetId: claim.id,
      userId: input.userId,
      meta: { amountUsd: total.toFixed(), commissions: rows.length },
    });
    return { claimId: claim.id, amountUsd: total.toFixed() };
  }, TX);
}
