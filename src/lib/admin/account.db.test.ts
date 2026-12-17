import { beforeEach, describe, expect, it } from "vitest";
import { setTradingProgress, serviceAdjust, upgradeAccount, verifyAccount } from "@/lib/admin/account";
import { loadDashboard } from "@/lib/dashboard/load";
import { NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const NOW = new Date("2026-12-07T10:00:00Z");
const DAY_MS = 86_400_000;
let admin: string;
let userId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
});

describe("upgradeAccount", () => {
  it("puts the user on the plan for a full term from today and notifies them", async () => {
    const { plan, until } = await upgradeAccount(db, { actorId: admin, userId, plan: "PRIME", now: NOW });
    expect(plan).toBe("PRIME");
    expect(until.getTime()).toBe(NOW.getTime() + 30 * DAY_MS);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ plan: "PRIME", planExpiresAt: until });
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your account was upgraded");
    expect(note.body).toContain("Prime");
    expect(await db.auditLog.count({ where: { action: "account.upgrade", targetId: userId } })).toBe(1);
  });

  it("refuses non-admins, unknown plans, disabled plans and unknown users", async () => {
    await expect(upgradeAccount(db, { actorId: userId, userId, plan: "PRIME" })).rejects.toThrow(NotAdminError);
    await expect(upgradeAccount(db, { actorId: admin, userId, plan: "GOLD" as never })).rejects.toThrow(ValidationError);
    await db.subscriptionPlan.update({ where: { plan: "PRIME" }, data: { enabled: false } });
    await expect(upgradeAccount(db, { actorId: admin, userId, plan: "PRIME" })).rejects.toThrow(ValidationError);
    await expect(upgradeAccount(db, { actorId: admin, userId: "nope", plan: "PRIME" })).rejects.toThrow();
    expect(await db.notification.count()).toBe(0);
  });
});

describe("serviceAdjust", () => {
  it("extends from today when there is no term yet, and from the existing term otherwise", async () => {
    const { until } = await serviceAdjust(db, { actorId: admin, userId, days: "10", now: NOW });
    expect(until.getTime()).toBe(NOW.getTime() + 10 * DAY_MS);
    const { until: extended } = await serviceAdjust(db, { actorId: admin, userId, days: 5, now: NOW });
    expect(extended.getTime()).toBe(until.getTime() + 5 * DAY_MS);
    const freshUser = await createUser();
    const expired = new Date(NOW.getTime() - DAY_MS);
    const { until: fresh } = await serviceAdjust(db, { actorId: admin, userId: freshUser.user.id, days: "3", now: expired });
    expect(fresh.getTime()).toBe(expired.getTime() + 3 * DAY_MS);
    expect(await db.auditLog.count({ where: { action: "service.adjust" } })).toBe(3);
  });

  it("refuses bad day counts and non-admins", async () => {
    for (const days of ["0", "366", "1.5", "abc", ""]) await expect(serviceAdjust(db, { actorId: admin, userId, days })).rejects.toThrow(ValidationError);
    await expect(serviceAdjust(db, { actorId: userId, userId, days: "30" })).rejects.toThrow(NotAdminError);
    expect(await db.user.findUniqueOrThrow({ where: { id: userId } }).then((u) => u.planExpiresAt)).toBeNull();
  });
});

describe("setTradingProgress", () => {
  it("stores the percentage and the dashboard shows it", async () => {
    expect(await setTradingProgress(db, { actorId: admin, userId, progress: "65" })).toEqual({ progress: 65 });
    expect((await loadDashboard(db, userId, "REAL", NOW)).trading).toMatchObject({ progressPct: 65 });
    expect(await db.auditLog.count({ where: { action: "user.trading_progress_set", targetId: userId } })).toBe(1);
  });

  it("refuses fractions, out-of-range values and non-admins", async () => {
    for (const progress of ["-1", "101", "12.5", "abc"]) await expect(setTradingProgress(db, { actorId: admin, userId, progress })).rejects.toThrow(ValidationError);
    await expect(setTradingProgress(db, { actorId: userId, userId, progress: "50" })).rejects.toThrow(NotAdminError);
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).tradingProgress).toBe(0);
  });
});

describe("verifyAccount", () => {
  it("marks the account verified with a standing reason when none is given", async () => {
    await verifyAccount(db, { actorId: admin, userId });
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).verificationStatus).toBe("VERIFIED");
    await verifyAccount(db, { actorId: admin, userId, reason: "Documents checked" });
    expect(await db.auditLog.count({ where: { action: "user.verification_set" } })).toBeGreaterThanOrEqual(2);
    await expect(verifyAccount(db, { actorId: userId, userId })).rejects.toThrow(NotAdminError);
  });
});