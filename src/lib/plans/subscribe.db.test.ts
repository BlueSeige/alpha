import { beforeEach, describe, expect, it } from "vitest";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { listPlansAdmin, listSubscriptions, setReferralRate, updatePlan } from "@/lib/plans/admin";
import { subscribe } from "@/lib/plans/subscribe";
import { claimReferralRewards, NOTHING_TO_CLAIM } from "@/lib/referrals";
import { db, resetDb } from "@/test/db";
import { createUser, fund, seedTestAssets } from "@/test/fixtures";

const T0 = new Date("2026-12-01T00:00:00Z");
const DAY = 86_400_000;
let admin: string;
let userId: string;
let real: string;
let demo: string;
let n = 0;

const sub = (extra: { plan?: string; key?: string; now?: Date; userId?: string } = {}) =>
  subscribe(db, { userId: extra.userId ?? userId, plan: extra.plan ?? "PRIME", idempotencyKey: extra.key ?? `s-${++n}`, now: extra.now ?? T0 });
const usd = async (accountId: string, bucket: "AVAILABLE" | "LOCKED" = "AVAILABLE") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  real = u.accountIds.REAL;
  demo = u.accountIds.DEMO;
  await fund(real, "USD", "200");
  await fund(demo, "USD", "1000");
});

describe("subscribe", () => {
  it("debits REAL USD, sets the plan and end date, notifies and audits", async () => {
    const { subscription, replayed } = await sub();
    expect(replayed).toBe(false);
    expect(subscription.priceUsd.toFixed()).toBe("49");
    expect(subscription.endsAt.getTime()).toBe(T0.getTime() + 30 * DAY);
    expect(await usd(real)).toBe("151");
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.plan).toBe("PRIME");
    expect(user.planExpiresAt?.getTime()).toBe(T0.getTime() + 30 * DAY);
    expect(await db.notification.count({ where: { userId, title: "Prime activated" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "subscription.purchase", userId } })).toBe(1);
    expect(await db.ledgerEntry.count({ where: { type: "SUBSCRIPTION" } })).toBe(1);
    expect(await reconcile(db, real)).toEqual([]);
  });

  it("never spends demo money", async () => {
    await db.balance.updateMany({ where: { accountId: real }, data: { amount: "10" } });
    await expect(sub()).rejects.toBeInstanceOf(InsufficientFundsError);
    expect(await usd(demo)).toBe("1000");
    expect(await db.subscription.count()).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).plan).toBe("STARTER");
  });

  it("refuses the free plan, unknown plans and a disabled plan", async () => {
    await expect(sub({ plan: "STARTER" })).rejects.toThrow(/free/);
    await expect(sub({ plan: "GOLD" })).rejects.toThrow(/Choose a plan/);
    await db.subscriptionPlan.update({ where: { plan: "PRIME" }, data: { enabled: false } });
    await expect(sub()).rejects.toThrow(/not available/);
    expect(await usd(real)).toBe("200");
  });

  it("a renewal while Prime is running extends from the current end; after expiry it starts now", async () => {
    await sub();
    const second = await sub({ now: new Date(T0.getTime() + 10 * DAY) });
    expect(second.subscription.startsAt.getTime()).toBe(T0.getTime() + 30 * DAY);
    expect(second.subscription.endsAt.getTime()).toBe(T0.getTime() + 60 * DAY);
    expect(await usd(real)).toBe("102");
    await fund(real, "USD", "100");
    const late = new Date(T0.getTime() + 90 * DAY);
    const third = await sub({ now: late });
    expect(third.subscription.startsAt.getTime()).toBe(late.getTime());
    expect(third.subscription.endsAt.getTime()).toBe(late.getTime() + 30 * DAY);
  });

  it("replays its own key without charging twice and refuses another user's key", async () => {
    await sub({ key: "same" });
    expect((await sub({ key: "same" })).replayed).toBe(true);
    expect(await usd(real)).toBe("151");
    const other = await createUser();
    await fund(other.accountIds.REAL, "USD", "100");
    await expect(sub({ key: "same", userId: other.user.id })).rejects.toThrow(/different request/);
  });

  it("two simultaneous renewals with different keys queue one after the other", async () => {
    await fund(real, "USD", "100");
    const [a, b] = await Promise.all([sub({ key: "a" }), sub({ key: "b" })]);
    const ends = [a.subscription.endsAt.getTime(), b.subscription.endsAt.getTime()].sort();
    expect(ends).toEqual([T0.getTime() + 30 * DAY, T0.getTime() + 60 * DAY]);
    expect(await usd(real)).toBe("202");
  });

  it("insufficient funds writes nothing", async () => {
    await db.balance.updateMany({ where: { accountId: real }, data: { amount: "48.99" } });
    await expect(sub()).rejects.toBeInstanceOf(InsufficientFundsError);
    expect(await db.subscription.count()).toBe(0);
    expect(await db.notification.count()).toBe(0);
  });
});

describe("subscribe with a referrer", () => {
  let referrer: string;
  let referrerReal: string;
  beforeEach(async () => {
    const r = await createUser();
    referrer = r.user.id;
    referrerReal = r.accountIds.REAL;
    await db.user.update({ where: { id: userId }, data: { referredById: referrer } });
  });

  it("accrues floor(49 x 10%) = 4.90 for the referrer at the rate then in force, and posts nothing until claimed", async () => {
    await sub();
    const commission = await db.referralCommission.findFirstOrThrow({ where: { referrerId: referrer } });
    expect(commission.amountUsd.toFixed()).toBe("4.9");
    expect(commission.ratePct.toFixed()).toBe("10");
    expect(commission.claimId).toBeNull();
    expect(await usd(referrerReal)).toBe("0");
  });

  it("claim credits the whole balance once, and a second claim finds nothing", async () => {
    await sub();
    await fund(real, "USD", "100");
    await sub({ now: new Date(T0.getTime() + 40 * DAY) });
    const first = await claimReferralRewards(db, { userId: referrer });
    expect(first.amountUsd).toBe("9.8");
    expect(await usd(referrerReal)).toBe("9.8");
    await expect(claimReferralRewards(db, { userId: referrer })).rejects.toThrow(NOTHING_TO_CLAIM);
    expect(await usd(referrerReal)).toBe("9.8");
    expect(await db.ledgerEntry.count({ where: { type: "REFERRAL_COMMISSION" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "referral.claim" } })).toBe(1);
    expect(await reconcile(db, referrerReal)).toEqual([]);
  });

  it("two simultaneous claims pay once", async () => {
    await sub();
    const results = await Promise.allSettled([claimReferralRewards(db, { userId: referrer }), claimReferralRewards(db, { userId: referrer }), claimReferralRewards(db, { userId: referrer })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await usd(referrerReal)).toBe("4.9");
    expect(await db.referralClaim.count()).toBe(1);
  });

  it("a claim only takes the claimant's own commissions", async () => {
    await sub();
    const stranger = (await createUser()).user.id;
    await expect(claimReferralRewards(db, { userId: stranger })).rejects.toThrow(NOTHING_TO_CLAIM);
  });

  it("a rate of 0 accrues nothing, and the commission row cannot be edited afterwards", async () => {
    await setReferralRate(db, { actorId: admin, pct: "0" });
    await sub();
    expect(await db.referralCommission.count()).toBe(0);
    await setReferralRate(db, { actorId: admin, pct: "20" });
    await fund(real, "USD", "100");
    await sub({ now: new Date(T0.getTime() + 40 * DAY) });
    const row = await db.referralCommission.findFirstOrThrow();
    expect(row.amountUsd.toFixed()).toBe("9.8");
    await expect(db.referralCommission.update({ where: { id: row.id }, data: { amountUsd: "100" } })).rejects.toThrow();
    await expect(db.referralCommission.delete({ where: { id: row.id } })).rejects.toThrow();
  });

  it("a user with no referrer accrues nothing", async () => {
    await db.user.update({ where: { id: userId }, data: { referredById: null } });
    await sub();
    expect(await db.referralCommission.count()).toBe(0);
  });
});

describe("plan admin", () => {
  it("lists, updates price and text with audit and refuses bad input", async () => {
    const before = await listPlansAdmin(db, admin);
    expect(before.plans.map((p) => p.plan)).toEqual(["STARTER", "PRIME"]);
    expect(before.commissionPct).toBe("10");
    const base = { actorId: admin, plan: "PRIME" as const, name: "Prime", priceUsd: "59.5", durationDays: "30", features: ["A", " ", "B"], enabled: true };
    await updatePlan(db, base);
    const prime = (await listPlansAdmin(db, admin)).plans.find((p) => p.plan === "PRIME")!;
    expect(prime).toMatchObject({ priceUsd: "59.5", features: ["A", "B"] });
    expect(await db.auditLog.count({ where: { action: "plan.update" } })).toBe(1);
    await expect(updatePlan(db, { ...base, priceUsd: "10.00001" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updatePlan(db, { ...base, priceUsd: "0" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updatePlan(db, { ...base, durationDays: "0" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updatePlan(db, { ...base, name: " " })).rejects.toBeInstanceOf(ValidationError);
    await expect(updatePlan(db, { ...base, actorId: userId })).rejects.toThrow();
  });

  it("Starter is text only: price, length and availability cannot change", async () => {
    await updatePlan(db, { actorId: admin, plan: "STARTER", name: "Basic", priceUsd: "99", durationDays: "99", features: ["x"], enabled: false });
    const starter = (await listPlansAdmin(db, admin)).plans.find((p) => p.plan === "STARTER")!;
    expect(starter).toMatchObject({ name: "Basic", priceUsd: "0", durationDays: 0, enabled: true });
  });

  it("the referral rate is 0 to 50 with two decimals at most", async () => {
    await setReferralRate(db, { actorId: admin, pct: "12.5" });
    expect((await listPlansAdmin(db, admin)).commissionPct).toBe("12.5");
    for (const bad of ["51", "-1", "1.234", "abc", ""]) await expect(setReferralRate(db, { actorId: admin, pct: bad })).rejects.toThrow();
    await expect(setReferralRate(db, { actorId: userId, pct: "5" })).rejects.toThrow();
    expect(await db.auditLog.count({ where: { action: "referral.rate_set" } })).toBe(1);
  });

  it("lists recent subscriptions for admins only", async () => {
    await sub();
    const rows = await listSubscriptions(db, admin);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ plan: "PRIME", priceUsd: "49", userId });
    await expect(listSubscriptions(db, userId)).rejects.toThrow();
  });
});
