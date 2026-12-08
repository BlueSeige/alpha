import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EarnProduct } from "@/generated/prisma/client";
import { closePositionEarly, listEarnPositions, listEarnProducts, saveEarnProduct, type SaveEarnProductInput } from "@/lib/earn/admin";
import { openPosition, type OpenPositionInput } from "@/lib/earn/open";
import { settleEarnLazily, settleMatured } from "@/lib/earn/settle";
import { restrictUser } from "@/lib/admin/restrictions";
import { InsufficientFundsError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { db, resetDb } from "@/test/db";
import { createUser, fund, seedTestAssets } from "@/test/fixtures";

const T0 = new Date("2026-12-01T00:00:00Z");
const DAY = 86_400_000;
let admin: string;
let userId: string;
let demo: string;
let real: string;
let eth: string;
let usd: string;
let stake: EarnProduct;
let n = 0;

const bal = async (accountId: string, symbol: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol } } }))?.amount.toFixed() ?? "0";
const open = (extra: Partial<OpenPositionInput> = {}) =>
  openPosition(db, { userId, mode: "DEMO", productId: stake.id, amount: "10", idempotencyKey: `e-${++n}`, now: T0, ...extra });

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  eth = (await db.asset.findUniqueOrThrow({ where: { symbol: "ETH" } })).id;
  usd = (await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } })).id;
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
  await fund(demo, "ETH", "100");
  await fund(real, "ETH", "100");
  stake = await db.earnProduct.create({
    data: { kind: "STAKE", name: "ETH Pool", assetId: eth, roiPct: "4.5", termDays: 30, minAmount: "1", maxAmount: "50" },
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("openPosition", () => {
  it("moves the amount to LOCKED, snapshots roi and term, and audits", async () => {
    const { position, replayed } = await open();
    expect(replayed).toBe(false);
    expect(position).toMatchObject({ status: "ACTIVE", kind: "STAKE", termDays: 30 });
    expect(position.roiPct.toFixed()).toBe("4.5");
    expect(position.maturesAt?.getTime()).toBe(T0.getTime() + 30 * DAY);
    expect(await bal(demo, "ETH", "AVAILABLE")).toBe("90");
    expect(await bal(demo, "ETH", "LOCKED")).toBe("10");
    const legs = await db.ledgerEntry.findMany({ where: { type: "EARN_OPEN" } });
    expect(legs).toHaveLength(2);
    expect(await db.auditLog.count({ where: { action: "earn.open", userId } })).toBe(1);
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("an admin edit of the product leaves an open position's roi and term unchanged", async () => {
    const { position } = await open();
    await db.earnProduct.update({ where: { id: stake.id }, data: { roiPct: "50", termDays: 3 } });
    const row = await db.earnPosition.findUniqueOrThrow({ where: { id: position.id } });
    expect(row.roiPct.toFixed()).toBe("4.5");
    expect(row.termDays).toBe(30);
  });

  it("refuses REAL while simulation is off and allows it while on", async () => {
    await expect(open({ mode: "REAL" })).rejects.toThrow(/demo accounts/);
    expect(await db.earnPosition.count()).toBe(0);
    expect(await bal(real, "ETH", "AVAILABLE")).toBe("100");
    vi.stubEnv("SIMULATION_MODE", "true");
    await open({ mode: "REAL" });
    expect(await bal(real, "ETH", "LOCKED")).toBe("10");
  });

  it("enforces the minimum, the maximum, the scale and insufficient funds", async () => {
    await expect(open({ amount: "0.99" })).rejects.toThrow(/minimum/);
    await expect(open({ amount: "50.01" })).rejects.toThrow(/maximum/);
    await expect(open({ amount: "abc" })).rejects.toThrow();
    await db.earnProduct.update({ where: { id: stake.id }, data: { maxAmount: null } });
    await expect(open({ amount: "101" })).rejects.toBeInstanceOf(InsufficientFundsError);
    expect(await db.earnPosition.count()).toBe(0);
    expect(await db.ledgerEntry.count({ where: { type: "EARN_OPEN" } })).toBe(0);
  });

  it("refuses a disabled product, a disabled asset and an unknown product", async () => {
    await db.earnProduct.update({ where: { id: stake.id }, data: { enabled: false } });
    await expect(open()).rejects.toThrow(/not available/);
    await db.earnProduct.update({ where: { id: stake.id }, data: { enabled: true } });
    await db.asset.update({ where: { id: eth }, data: { enabled: false } });
    await expect(open()).rejects.toThrow(/not available/);
    await expect(open({ productId: "nope" })).rejects.toThrow(/not available/);
  });

  it("refuses a restricted user", async () => {
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "Review" });
    await expect(open()).rejects.toThrow();
    expect(await db.earnPosition.count()).toBe(0);
  });

  it("replays its own key, refuses another user's key and runs a simultaneous same-key pair once", async () => {
    const first = await open({ idempotencyKey: "k" });
    expect((await open({ idempotencyKey: "k" })).replayed).toBe(true);
    const other = (await createUser()).user.id;
    await expect(openPosition(db, { userId: other, mode: "DEMO", productId: stake.id, amount: "10", idempotencyKey: "k" })).rejects.toThrow(/different request/);
    expect(await bal(demo, "ETH", "LOCKED")).toBe("10");
    expect(first.replayed).toBe(false);
    const results = await Promise.allSettled([open({ idempotencyKey: "r" }), open({ idempotencyKey: "r" })]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await db.earnPosition.count()).toBe(2);
    expect(await bal(demo, "ETH", "LOCKED")).toBe("20");
  });
});

describe("settleMatured", () => {
  const after = new Date(T0.getTime() + 31 * DAY);

  it("pays principal + floor(principal x roi / 100) once and closes the row consistently", async () => {
    const { position } = await open({ amount: "10.00000001" });
    const result = await settleMatured(db, { now: after });
    expect(result).toMatchObject({ checked: 1, settled: 1, skipped: 0, failed: 0 });
    const row = await db.earnPosition.findUniqueOrThrow({ where: { id: position.id } });
    expect(row).toMatchObject({ status: "CLOSED", closedBy: null });
    expect(row.pnl?.toFixed()).toBe("0.45"); // 10.00000001 x 4.5% = 0.45000000045 floors
    expect(row.payout?.toFixed()).toBe("10.45000001");
    expect(await bal(demo, "ETH", "LOCKED")).toBe("0");
    expect(await bal(demo, "ETH", "AVAILABLE")).toBe("100.45");
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Your ETH Pool position matured");
    expect(note.createdBy).toBe("system");
    expect(await db.auditLog.count({ where: { action: "earn.mature" } })).toBe(1);
    expect(await reconcile(db, demo)).toEqual([]);
  });

  it("does nothing before the end date, and a second run pays nothing more", async () => {
    await open();
    expect(await settleMatured(db, { now: new Date(T0.getTime() + 29 * DAY) })).toMatchObject({ checked: 0, settled: 0 });
    await settleMatured(db, { now: after });
    expect(await settleMatured(db, { now: after })).toMatchObject({ checked: 0, settled: 0 });
    expect(await db.ledgerEntry.count({ where: { type: "EARN_CLOSE" } })).toBe(2);
    expect(await bal(demo, "ETH", "AVAILABLE")).toBe("100.45");
  });

  it("settles once when the cron and a page load race (the loser is skipped)", async () => {
    await open();
    const results = await Promise.all([settleMatured(db, { now: after }), settleMatured(db, { userId, now: after }), settleMatured(db, { now: after })]);
    expect(results.reduce((sum, r) => sum + r.settled, 0)).toBe(1);
    expect(results.reduce((sum, r) => sum + r.failed, 0)).toBe(0);
    expect(await db.ledgerEntry.count({ where: { type: "EARN_CLOSE" } })).toBe(2);
    expect(await bal(demo, "ETH", "AVAILABLE")).toBe("100.45");
    expect(await db.notification.count({ where: { userId } })).toBe(1);
  });

  it("a zero-ROI position pays the principal with no failure", async () => {
    await db.earnProduct.update({ where: { id: stake.id }, data: { roiPct: "0" } });
    await open();
    expect(await settleMatured(db, { now: after })).toMatchObject({ settled: 1, failed: 0 });
    expect(await bal(demo, "ETH", "AVAILABLE")).toBe("100");
  });

  it("honours the limit and the user filter", async () => {
    const other = await createUser();
    await fund(other.accountIds.DEMO, "ETH", "100");
    await open();
    await open();
    await openPosition(db, { userId: other.user.id, mode: "DEMO", productId: stake.id, amount: "10", idempotencyKey: "o", now: T0 });
    expect(await settleMatured(db, { now: after, limit: 1 })).toMatchObject({ checked: 1, settled: 1 });
    expect(await settleMatured(db, { now: after, userId: other.user.id })).toMatchObject({ checked: 1, settled: 1 });
    expect(await db.earnPosition.count({ where: { status: "ACTIVE" } })).toBe(1);
  });

  it("pays a matured REAL position even when simulation is off", async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    await open({ mode: "REAL" });
    vi.stubEnv("SIMULATION_MODE", "false");
    expect(await settleMatured(db, { now: after })).toMatchObject({ settled: 1 });
    expect(await bal(real, "ETH", "AVAILABLE")).toBe("100.45");
  });

  it("settleEarnLazily pays only that user's and never throws", async () => {
    await open();
    expect(await settleEarnLazily(db, userId)).toBe(0); // not due yet in real time
    await db.earnPosition.updateMany({ data: { maturesAt: new Date(Date.now() - 1000) } });
    expect(await settleEarnLazily(db, userId)).toBe(1);
    const broken = { earnPosition: { findMany: () => Promise.reject(new Error("db down")) } } as unknown as typeof db;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await settleEarnLazily(broken, userId)).toBe(0);
  });
});

describe("closePositionEarly", () => {
  it("returns the principal only, notifies, audits and refuses a second close", async () => {
    const { position } = await open();
    await closePositionEarly(db, { actorId: admin, positionId: position.id, reason: "Account reset", now: T0 });
    const row = await db.earnPosition.findUniqueOrThrow({ where: { id: position.id } });
    expect(row).toMatchObject({ status: "CLOSED", closedBy: admin });
    expect(row.payout?.toFixed()).toBe("10");
    expect(row.pnl?.toFixed()).toBe("0");
    expect(await bal(demo, "ETH", "AVAILABLE")).toBe("100");
    expect(await bal(demo, "ETH", "LOCKED")).toBe("0");
    expect(await db.notification.count({ where: { userId, title: { contains: "closed by an administrator" } } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "earn.close_early" } })).toBe(1);
    await expect(closePositionEarly(db, { actorId: admin, positionId: position.id, reason: "again" })).rejects.toThrow(/already closed/);
    expect(await db.ledgerEntry.count({ where: { type: "EARN_CLOSE" } })).toBe(2);
  });

  it("an early close racing with maturity pays exactly once", async () => {
    const { position } = await open();
    const results = await Promise.allSettled([
      closePositionEarly(db, { actorId: admin, positionId: position.id, reason: "x", now: T0 }),
      settleMatured(db, { now: new Date(T0.getTime() + 31 * DAY) }),
    ]);
    expect(results[1].status).toBe("fulfilled"); // settleMatured reports a skip instead of throwing
    expect(results.filter((r) => r.status === "rejected").length).toBeLessThanOrEqual(1); // the admin loses with "already closed" when maturity won
    expect(await db.ledgerEntry.count({ where: { type: "EARN_CLOSE" } })).toBe(2);
    expect(await bal(demo, "ETH", "LOCKED")).toBe("0");
    expect(["100", "100.45"]).toContain(await bal(demo, "ETH", "AVAILABLE"));
  });

  it("needs a reason, an admin and a known position", async () => {
    const { position } = await open();
    await expect(closePositionEarly(db, { actorId: admin, positionId: position.id, reason: " " })).rejects.toThrow();
    await expect(closePositionEarly(db, { actorId: userId, positionId: position.id, reason: "x" })).rejects.toThrow();
    await expect(closePositionEarly(db, { actorId: admin, positionId: "nope", reason: "x" })).rejects.toThrow(/Unknown position/);
    expect(await bal(demo, "ETH", "LOCKED")).toBe("10");
  });
});

describe("saveEarnProduct", () => {
  const base = (extra: Partial<SaveEarnProductInput> = {}): SaveEarnProductInput => ({
    actorId: admin, kind: "STAKE", name: "New pool", description: "", assetSymbol: "BTC", roiPct: "3", termDays: "14", cycle: "DAILY",
    minAmount: "0.01", maxAmount: "", enabled: true, sortOrder: "", ...extra,
  });

  it("creates and edits a product with an audit row, and the kind cannot change", async () => {
    const { id } = await saveEarnProduct(db, base());
    await saveEarnProduct(db, base({ id, roiPct: "5" }));
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id } })).roiPct.toFixed()).toBe("5");
    expect(await db.auditLog.count({ where: { action: "earn.product_save" } })).toBe(2);
    await expect(saveEarnProduct(db, base({ id, kind: "MINING" }))).rejects.toThrow(/cannot be changed/);
  });

  it("validates the asset per kind and the kind-specific fields", async () => {
    await expect(saveEarnProduct(db, base({ assetSymbol: "USD" }))).rejects.toThrow(/crypto/);
    await expect(saveEarnProduct(db, base({ kind: "REAL_ESTATE", assetSymbol: "BTC", totalUnits: "10" }))).rejects.toThrow(/USD/);
    await expect(saveEarnProduct(db, base({ kind: "REAL_ESTATE", assetSymbol: "USD", minAmount: "100" }))).rejects.toThrow(/shares is required/);
    await expect(saveEarnProduct(db, base({ totalUnits: "10" }))).rejects.toThrow(/real estate only/);
    await expect(saveEarnProduct(db, base({ hashrateGhsPerUnit: "5" }))).rejects.toThrow(/mining only/);
    await expect(saveEarnProduct(db, base({ strategy: "x" }))).rejects.toThrow(/real estate only/);
    await expect(saveEarnProduct(db, base({ kind: "COPY", assetSymbol: "USD", minAmount: "100", termDays: "" }))).rejects.toThrow(/profile is required/);
    await expect(saveEarnProduct(db, base({ roiPct: "1001" }))).rejects.toThrow();
    await expect(saveEarnProduct(db, base({ maxAmount: "0.001" }))).rejects.toThrow(/below the minimum/);
    await expect(saveEarnProduct(db, base({ actorId: userId }))).rejects.toThrow();
  });

  it("stores a valid picture key in the profile and refuses unknown keys or other kinds", async () => {
    const re = { kind: "REAL_ESTATE", assetSymbol: "USD", minAmount: "100", totalUnits: "10" };
    const { id } = await saveEarnProduct(db, base({ ...re, imageKey: "villa-dusk" }));
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id } })).profile).toEqual({ imageKey: "villa-dusk" });
    await saveEarnProduct(db, base({ ...re, id, imageKey: "" }));
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id } })).profile).toBeNull();
    await expect(saveEarnProduct(db, base({ ...re, imageKey: "amber" }))).rejects.toThrow(/available pictures/);
    await expect(saveEarnProduct(db, base({ imageKey: "amber" }))).rejects.toThrow(/experts and real-estate/);
    const profile = { handle: "@p", followers: "1", winRatePct: "50", profitSharePct: "10", wins: "1", losses: "1", trades: "2" };
    const copy = { kind: "COPY", assetSymbol: "USD", minAmount: "100", termDays: "", profile };
    const expert = await saveEarnProduct(db, base({ ...copy, imageKey: "teal" }));
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: expert.id } })).profile).toMatchObject({ handle: "@p", imageKey: "teal" });
  });
});

describe("admin lists", () => {
  it("lists positions with filters and counts per product", async () => {
    const { position } = await open();
    await open();
    await closePositionEarly(db, { actorId: admin, positionId: position.id, reason: "x", now: T0 });
    expect(await listEarnPositions(db, admin)).toHaveLength(2);
    expect(await listEarnPositions(db, admin, { status: "ACTIVE" })).toHaveLength(1);
    expect(await listEarnPositions(db, admin, { kind: "MINING" })).toHaveLength(0);
    expect(await listEarnPositions(db, admin, { search: position.reference.slice(0, 6) })).toHaveLength(1);
    const { products } = await listEarnProducts(db, admin, "STAKE");
    expect(products[0]).toMatchObject({ positions: 2, activePositions: 1 });
    expect(usd).toBeTruthy();
  });
});
