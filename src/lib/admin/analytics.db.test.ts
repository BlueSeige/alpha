import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAnalytics } from "@/lib/admin/analytics";
import { approveCard, requestCard } from "@/lib/cards";
import { openPosition } from "@/lib/earn/open";
import { submitKyc } from "@/lib/kyc/submit";
import { subscribe } from "@/lib/plans/subscribe";
import { purchaseSignal } from "@/lib/signals/purchase";
import { openTrade } from "@/lib/trades/open";
import { addToVault } from "@/lib/vaults";
import { db, resetDb } from "@/test/db";
import { createFakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const NOW = new Date("2026-12-10T00:00:00Z");
const PNG = { name: "a.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]) };
let admin: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
});
afterEach(() => vi.unstubAllEnvs());

describe("loadAnalytics", () => {
  it("is admin only", async () => {
    const u = (await createUser()).user.id;
    await expect(loadAnalytics(db, u, NOW)).rejects.toThrow();
  });

  it("is all zeros on an empty platform apart from the admin", async () => {
    const a = await loadAnalytics(db, admin, NOW);
    expect(a.users).toMatchObject({ total: 1, verified: 0, pendingKyc: 0, suspended: 0 });
    expect(a.transfers.deposits).toEqual({ count: 0, usd: "0.00" });
    expect(a.trades).toEqual({ open: 0, openReal: 0, closed: 0 });
    expect(a.earn.map((e) => [e.kind, e.active, e.realUsd])).toEqual([["STAKE", 0, "0.00"], ["MINING", 0, "0.00"], ["REAL_ESTATE", 0, "0.00"], ["COPY", 0, "0.00"]]);
    expect(a).toMatchObject({ prime: 0, cards: { active: 0, frozen: 0, requested: 0 }, coldStorageUsd: "0.00", signalPurchases: { count: 0, realUsd: "0.00" } });
  });

  it("matches what the database holds after real activity", async () => {
    const NOW = new Date(); // trade pricing refuses a feed time in the future, so this test runs on the real clock
    const feed = createFakeFeed();
    feed.prices.set("BTCUSDT", "50000");
    const u1 = await createUser();
    const u2 = await createUser();
    const u3 = await createUser();
    await db.user.update({ where: { id: u3.user.id }, data: { suspendedAt: new Date("2026-12-09T00:00:00Z"), createdAt: new Date("2026-11-01T00:00:00Z") } });
    await db.user.update({ where: { id: u2.user.id }, data: { verificationStatus: "VERIFIED" } });
    await fund(u1.accountIds.REAL, "USD", "1000");
    await fund(u1.accountIds.REAL, "ETH", "10");
    await fund(u1.accountIds.DEMO, "USD", "1000");
    await fund(u2.accountIds.REAL, "USD", "1000");

    // transfers: two completed deposits, one completed withdrawal, one pending deposit
    const usd = (await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } })).id;
    const transfer = (kind: "DEPOSIT" | "WITHDRAWAL", status: "COMPLETED" | "PENDING", usdValue: string, ref: string) =>
      db.transfer.create({ data: { userId: u1.user.id, kind, method: "BANK", assetId: usd, reference: ref, amount: usdValue, usdValue, status, idempotencyKey: ref, ...(status === "COMPLETED" ? { decidedAt: NOW, decidedBy: admin } : {}) } });
    await transfer("DEPOSIT", "COMPLETED", "100.5", "T1");
    await transfer("DEPOSIT", "COMPLETED", "200", "T2");
    await transfer("WITHDRAWAL", "COMPLETED", "50", "T3");
    await transfer("DEPOSIT", "PENDING", "999", "T4");

    // kyc pending for u1
    await submitKyc(db, { userId: u1.user.id, docType: "PASSPORT", files: { FRONT: PNG, SELFIE: PNG } });

    // trades: one open REAL, one open DEMO
    await openTrade(db, feed, { userId: u1.user.id, mode: "REAL", symbol: "BTC", direction: "BUY", stake: "100", leverage: "5", durationSeconds: "120", idempotencyKey: "t1", now: NOW });
    await openTrade(db, feed, { userId: u1.user.id, mode: "DEMO", symbol: "BTC", direction: "BUY", stake: "50", leverage: "5", durationSeconds: "120", idempotencyKey: "t2", now: NOW });

    vi.stubEnv("SIMULATION_MODE", "true"); // platform products on a REAL account need it

    // earn: 2 ETH staked REAL (1500 each = 3000), and a demo stake that must not count in USD
    const eth = (await db.asset.findUniqueOrThrow({ where: { symbol: "ETH" } })).id;
    const pool = await db.earnProduct.create({ data: { kind: "STAKE", name: "P", assetId: eth, roiPct: "5", termDays: 30, minAmount: "1" } });
    await fund(u1.accountIds.DEMO, "ETH", "5");
    await openPosition(db, { userId: u1.user.id, mode: "REAL", productId: pool.id, amount: "2", idempotencyKey: "e1", now: NOW });
    await openPosition(db, { userId: u1.user.id, mode: "DEMO", productId: pool.id, amount: "3", idempotencyKey: "e2", now: NOW });

    // prime for u2 (valid), cold storage 200 USD REAL for u1, a signal purchase REAL 99.5
    await subscribe(db, { userId: u2.user.id, plan: "PRIME", idempotencyKey: "s1", now: NOW });
    await addToVault(db, { userId: u1.user.id, mode: "REAL", symbol: "USD", amount: "200", idempotencyKey: "v1" });
    await addToVault(db, { userId: u1.user.id, mode: "REAL", symbol: "ETH", amount: "1", idempotencyKey: "v2" });
    const sig = await db.signalPlan.create({ data: { name: "G", priceUsd: "99.5", durationDays: 7, strength: 80 } });
    await purchaseSignal(db, { userId: u1.user.id, mode: "REAL", planId: sig.id, idempotencyKey: "g1", now: NOW });
    await purchaseSignal(db, { userId: u1.user.id, mode: "DEMO", planId: sig.id, idempotencyKey: "g2", now: NOW });

    // cards: one active, one requested
    const c1 = await requestCard(db, { userId: u1.user.id, idempotencyKey: "c1" }).catch(() => null);
    expect(c1).toBeNull(); // u1 is unverified
    await requestCard(db, { userId: u2.user.id, idempotencyKey: "c2" }).then((r) => approveCard(db, { actorId: admin, cardId: r.card.id }));

    const a = await loadAnalytics(db, admin, NOW);
    expect(a.users).toMatchObject({ total: 4, verified: 1, pendingKyc: 1, suspended: 1 });
    expect(a.users.newLast7Days).toBe(3); // the admin, u1 and u2; u3 was created a month ago
    expect(a.transfers).toEqual({ deposits: { count: 2, usd: "300.50" }, withdrawals: { count: 1, usd: "50.00" }, pendingDeposits: 1, pendingWithdrawals: 0 });
    expect(a.trades).toEqual({ open: 2, openReal: 1, closed: 0 });
    expect(a.earn.find((e) => e.kind === "STAKE")).toEqual({ kind: "STAKE", active: 2, realUsd: "3000.00" });
    expect(a.prime).toBe(1);
    expect(a.cards).toEqual({ active: 1, frozen: 0, requested: 0 });
    expect(a.signalPurchases).toEqual({ count: 2, realUsd: "99.50" });
    expect(a.coldStorageUsd).toBe("1700.00"); // 200 USD + 1 ETH at 1500
    expect(a.generatedAt).toEqual(NOW);

    // The figures follow the database, not a cache.
    expect(a.users.total).toBe(await db.user.count());
    expect(a.trades.open).toBe(await db.trade.count({ where: { status: "OPEN" } }));
  });

  it("counts an expired Prime plan as not Prime, and a plan with no end date as Prime", async () => {
    const u1 = (await createUser()).user.id;
    const u2 = (await createUser()).user.id;
    const u3 = (await createUser()).user.id;
    await db.user.update({ where: { id: u1 }, data: { plan: "PRIME", planExpiresAt: new Date("2026-12-09T00:00:00Z") } });
    await db.user.update({ where: { id: u2 }, data: { plan: "PRIME", planExpiresAt: null } });
    await db.user.update({ where: { id: u3 }, data: { plan: "PRIME", planExpiresAt: new Date("2026-12-11T00:00:00Z") } });
    expect((await loadAnalytics(db, admin, NOW)).prime).toBe(2);
  });
});
