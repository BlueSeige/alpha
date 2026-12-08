import { beforeEach, describe, expect, it } from "vitest";
import { attachReferrer, attachReferrerSafely, ensureReferralCode, loadReferrals } from "@/lib/referrals";
import { subscribe } from "@/lib/plans/subscribe";
import { db, resetDb } from "@/test/db";
import { createUser, fund, seedTestAssets } from "@/test/fixtures";

let referrer: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  referrer = (await createUser()).user.id;
});

const newcomer = async (code: string | null) => {
  const id = (await createUser()).user.id;
  if (code !== null) await db.user.update({ where: { id }, data: { referredByCode: code } });
  return id;
};

describe("ensureReferralCode", () => {
  it("creates an 8 character A-Z0-9 code once and keeps it", async () => {
    const code = await ensureReferralCode(db, referrer);
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
    expect(await ensureReferralCode(db, referrer)).toBe(code);
  });

  it("gives simultaneous callers the same code", async () => {
    const codes = await Promise.all(Array.from({ length: 6 }, () => ensureReferralCode(db, referrer)));
    expect(new Set(codes).size).toBe(1);
  });

  it("refuses an unknown user", async () => {
    await expect(ensureReferralCode(db, "ghost")).rejects.toThrow(/Unknown user/);
  });
});

describe("attachReferrer", () => {
  it("links a newcomer who typed the code, whatever its case", async () => {
    const code = await ensureReferralCode(db, referrer);
    const id = await newcomer(code.toLowerCase());
    expect(await attachReferrer(db, id)).toBe(referrer);
    expect((await db.user.findUniqueOrThrow({ where: { id } })).referredById).toBe(referrer);
  });

  it("ignores an unknown code, no code, and a user's own code", async () => {
    expect(await attachReferrer(db, await newcomer("NOSUCH12"))).toBeNull();
    expect(await attachReferrer(db, await newcomer(null))).toBeNull();
    const code = await ensureReferralCode(db, referrer);
    await db.user.update({ where: { id: referrer }, data: { referredByCode: code } });
    expect(await attachReferrer(db, referrer)).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: referrer } })).referredById).toBeNull();
  });

  it("does not move a user who already has a referrer", async () => {
    const code = await ensureReferralCode(db, referrer);
    const other = (await createUser()).user.id;
    const otherCode = await ensureReferralCode(db, other);
    const id = await newcomer(code);
    await attachReferrer(db, id);
    await db.user.update({ where: { id }, data: { referredByCode: otherCode } });
    expect(await attachReferrer(db, id)).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id } })).referredById).toBe(referrer);
  });

  it("the safe version never throws", async () => {
    const broken = { user: { findUnique: () => Promise.reject(new Error("db down")) } } as unknown as typeof db;
    await expect(attachReferrerSafely(broken, "x")).resolves.toBeUndefined();
  });
});

describe("loadReferrals", () => {
  it("shows masked names, counts, the balance after a friend subscribes, and searches by real name only", async () => {
    const code = await ensureReferralCode(db, referrer);
    const friend = await createUser();
    await db.user.update({ where: { id: friend.user.id }, data: { firstName: "Ada", lastName: "Lovelace", referredByCode: code } });
    await attachReferrer(db, friend.user.id);
    await fund(friend.accountIds.REAL, "USD", "100");
    await subscribe(db, { userId: friend.user.id, plan: "PRIME", idempotencyKey: "s" });
    const view = await loadReferrals(db, referrer);
    expect(view).toMatchObject({ code, balanceUsd: "4.9", claimedUsd: "0", invited: 1 });
    expect(view.referrals).toHaveLength(1);
    expect(view.referrals[0]).toMatchObject({ name: "A*** L.", plan: "PRIME" });
    expect(JSON.stringify(view)).not.toMatch(/Ada|Lovelace|@example/);
    expect((await loadReferrals(db, referrer, "lovel")).referrals).toHaveLength(1);
    expect((await loadReferrals(db, referrer, "example.com")).referrals).toHaveLength(0);
    expect((await loadReferrals(db, referrer, "zzz")).referrals).toHaveLength(0);
  });

  it("shows an ended friend plan as Starter", async () => {
    const code = await ensureReferralCode(db, referrer);
    const friend = (await createUser()).user.id;
    await db.user.update({ where: { id: friend }, data: { referredByCode: code, plan: "PRIME", planExpiresAt: new Date("2026-01-01") } });
    await attachReferrer(db, friend);
    expect((await loadReferrals(db, referrer)).referrals[0].plan).toBe("STARTER");
  });
});
