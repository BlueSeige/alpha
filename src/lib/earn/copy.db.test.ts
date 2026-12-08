import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EarnProduct } from "@/generated/prisma/client";
import { listCopyPositions, recordCopyResult, runningResult, stopCopy } from "@/lib/earn/copy";
import { openPosition, type OpenPositionInput } from "@/lib/earn/open";
import { saveEarnProduct } from "@/lib/earn/admin";
import { reconcile } from "@/lib/ledger/reconcile";
import { db, resetDb } from "@/test/db";
import { createUser, fund, seedTestAssets } from "@/test/fixtures";

const PAST = new Date(Date.now() - 3_600_000);
let admin: string;
let userId: string;
let demo: string;
let expert: EarnProduct;
let n = 0;

const bal = async (symbol: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId: demo, bucket, asset: { symbol } } }))?.amount.toFixed() ?? "0";
const copy = (extra: Partial<OpenPositionInput> = {}) =>
  openPosition(db, { userId, mode: "DEMO", productId: expert.id, amount: "1000", idempotencyKey: `c-${++n}`, now: PAST, ...extra });
const result = (percent: string, productId = expert.id, reason = "Trade closed") => recordCopyResult(db, { actorId: admin, productId, percent, reason });
const makePrime = (id = userId) => db.user.update({ where: { id }, data: { plan: "PRIME", planExpiresAt: null } });

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  await fund(demo, "USD", "5000");
  await makePrime();
  expert = await db.earnProduct.create({
    data: {
      kind: "COPY", name: "Alpha", assetId: usd.id, roiPct: "0", minAmount: "100",
      profile: { handle: "@alpha", followers: 10, winRatePct: 60, profitSharePct: 15, wins: 6, losses: 4, trades: 10 },
    },
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("opening a copy", () => {
  it("refuses a Starter user and allows Prime", async () => {
    await db.user.update({ where: { id: userId }, data: { plan: "STARTER" } });
    await expect(copy()).rejects.toThrow(/Prime/);
    expect(await db.earnPosition.count()).toBe(0);
    await makePrime();
    const { position } = await copy();
    expect(position).toMatchObject({ kind: "COPY", status: "ACTIVE", maturesAt: null, termDays: null });
    expect(position.profitSharePct?.toFixed()).toBe("15");
    expect(await bal("USD", "LOCKED")).toBe("1000");
  });

  it("refuses an expired Prime plan", async () => {
    await db.user.update({ where: { id: userId }, data: { planExpiresAt: new Date(Date.now() - 1000) } });
    await expect(copy({ now: undefined })).rejects.toThrow(/Prime/);
  });

  it("refuses REAL with simulation off, and below the minimum", async () => {
    await expect(copy({ mode: "REAL" })).rejects.toThrow(/demo accounts/);
    await expect(copy({ amount: "99" })).rejects.toThrow(/minimum/);
  });

  it("refuses a second ACTIVE copy of the same expert, even with different keys at once", async () => {
    const results = await Promise.allSettled([copy(), copy(), copy()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.earnPosition.count()).toBe(1);
    expect(await bal("USD", "LOCKED")).toBe("1000");
    await expect(copy()).rejects.toThrow(/already copying/);
  });

  it("replays its own key", async () => {
    const first = await copy({ idempotencyKey: "same" });
    expect(await copy({ idempotencyKey: "same" })).toMatchObject({ replayed: true, position: { id: first.position.id } });
  });
});

describe("recordCopyResult", () => {
  it("validates the percent, the reason and the product kind", async () => {
    await expect(result("0")).rejects.toThrow(/zero/);
    await expect(result("-100")).rejects.toThrow(/above -100/);
    await expect(result("100.1")).rejects.toThrow(/at most 100/);
    await expect(result("1.23456")).rejects.toThrow(/decimal/);
    await expect(result("abc")).rejects.toThrow();
    await expect(result("5", expert.id, " ")).rejects.toThrow();
    const stake = await db.earnProduct.create({ data: { kind: "STAKE", name: "S", assetId: expert.assetId, roiPct: "1", termDays: 5, minAmount: "1" } });
    await expect(result("5", stake.id)).rejects.toThrow(/copy-trading experts only/);
    await expect(recordCopyResult(db, { actorId: userId, productId: expert.id, percent: "5", reason: "x" })).rejects.toThrow();
    expect(await db.copyResult.count()).toBe(0);
    await result("99.9999");
    await result("-99.9999");
    expect(await db.copyResult.count()).toBe(2);
    expect(await db.auditLog.count({ where: { action: "copy.result" } })).toBe(2);
  });

  it("is append-only", async () => {
    const { id } = await result("5");
    await expect(db.copyResult.update({ where: { id }, data: { percent: "50" } })).rejects.toThrow();
    await expect(db.copyResult.delete({ where: { id } })).rejects.toThrow();
  });
});

describe("stopCopy", () => {
  it("+5% then -2% with a 15% share pays p + 0.03p - 0.0045p", async () => {
    const { position } = await copy();
    await result("5");
    await result("-2");
    const out = await stopCopy(db, { userId, positionId: position.id });
    expect(out).toEqual({ payout: "1025.5", result: "30" });
    expect(await bal("USD", "LOCKED")).toBe("0");
    expect(await bal("USD", "AVAILABLE")).toBe("5025.5"); // 5000 - 1000 + 1025.5
    const row = await db.earnPosition.findUniqueOrThrow({ where: { id: position.id } });
    expect(row).toMatchObject({ status: "CLOSED", closedBy: null });
    expect(row.pnl?.toFixed()).toBe("25.5");
    expect(await db.auditLog.count({ where: { action: "earn.copy_stop", userId } })).toBe(1);
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("a total loss pays 0 and posts no AVAILABLE leg", async () => {
    const { position } = await copy();
    await result("-60");
    await result("-70");
    const out = await stopCopy(db, { userId, positionId: position.id });
    expect(out.payout).toBe("0");
    expect(await bal("USD", "AVAILABLE")).toBe("4000");
    expect(await bal("USD", "LOCKED")).toBe("0");
    const close = await db.ledgerEntry.findMany({ where: { type: "EARN_CLOSE" } });
    expect(close).toHaveLength(1);
    expect(close[0].bucket).toBe("LOCKED");
  });

  it("a loss has no platform share", async () => {
    const { position } = await copy();
    await result("-10");
    expect(await stopCopy(db, { userId, positionId: position.id })).toEqual({ payout: "900", result: "-100" });
  });

  it("counts only results entered after the position started", async () => {
    await result("40", expert.id, "Before");
    const { position } = await copy({ now: new Date(Date.now() + 1000) });
    const running = await runningResult(db, { productId: expert.id, principal: position.principal, startedAt: position.startedAt, profitSharePct: position.profitSharePct });
    expect(running).toMatchObject({ count: 0, payout: "1000" });
    expect((await stopCopy(db, { userId, positionId: position.id })).payout).toBe("1000");
  });

  it("ignores results entered after the stop", async () => {
    const { position } = await copy();
    await stopCopy(db, { userId, positionId: position.id });
    await result("50");
    expect(await bal("USD", "AVAILABLE")).toBe("5000");
  });

  it("lists the running payout the stop would pay", async () => {
    await copy();
    await result("5");
    await result("-2");
    const [row] = await listCopyPositions(db, userId, "DEMO");
    expect(row.running).toMatchObject({ payout: "1025.5", result: "30", share: "4.5", count: 2 });
  });

  it("closes once when stopped twice at the same time", async () => {
    const { position } = await copy();
    await result("10");
    const results = await Promise.allSettled([stopCopy(db, { userId, positionId: position.id }), stopCopy(db, { userId, positionId: position.id })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await bal("USD", "AVAILABLE")).toBe("5085"); // 4000 + 1000 + 100 - 15
    expect(await db.ledgerEntry.count({ where: { type: "EARN_CLOSE" } })).toBe(2);
  });

  it("refuses another user's position and is allowed for a user who lost Prime", async () => {
    const { position } = await copy();
    const other = (await createUser()).user.id;
    await expect(stopCopy(db, { userId: other, positionId: position.id })).rejects.toThrow(/Unknown position/);
    await db.user.update({ where: { id: userId }, data: { plan: "STARTER" } });
    await expect(stopCopy(db, { userId, positionId: position.id })).resolves.toMatchObject({ payout: "1000" });
  });

  it("an admin early close returns the principal only", async () => {
    const { position } = await copy();
    await result("20");
    const { closePositionEarly } = await import("@/lib/earn/admin");
    await closePositionEarly(db, { actorId: admin, positionId: position.id, reason: "Reset" });
    expect(await bal("USD", "AVAILABLE")).toBe("5000");
  });
});

describe("copy product validation", () => {
  it("requires a profile and a USD asset", async () => {
    const base = { actorId: admin, kind: "COPY", name: "Beta", description: "", assetSymbol: "USD", roiPct: "0", termDays: "", cycle: "DAILY", minAmount: "100", maxAmount: "", enabled: true, sortOrder: "" };
    await expect(saveEarnProduct(db, { ...base, profile: undefined })).rejects.toThrow(/profile/);
    const profile = { handle: "@b", followers: "1", winRatePct: "50", profitSharePct: "101", wins: "1", losses: "1", trades: "2" };
    await expect(saveEarnProduct(db, { ...base, profile })).rejects.toThrow(/Profit share/);
    await expect(saveEarnProduct(db, { ...base, profile: { ...profile, profitSharePct: "20" } })).resolves.toHaveProperty("id");
  });
});
