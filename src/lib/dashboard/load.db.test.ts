import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadDashboard } from "@/lib/dashboard/load";
import { openPosition } from "@/lib/earn/open";
import { purchaseSignal } from "@/lib/signals/purchase";
import { addToVault } from "@/lib/vaults";
import { db, resetDb } from "@/test/db";
import { createUser, fund, seedTestAssets } from "@/test/fixtures";

const NOW = new Date("2026-12-07T10:00:00Z");
let userId: string;
let demo: string;
let real: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
});

afterEach(() => vi.unstubAllEnvs());

describe("loadDashboard", () => {
  it("is all zeros for an empty account", async () => {
    const d = await loadDashboard(db, userId, "REAL", NOW);
    expect(d).toMatchObject({ totalUsd: "0", availableUsd: "0", lockedUsd: "0", topAssets: [], signalStrength: null, activity: [] });
    expect(d.categories.crypto).toEqual({ usd: "0", pct: 0 });
    expect(d.trading).toMatchObject({ open: 0, closed: 0, winRatePct: 0, pnlUsd: "0" });
  });

  it("splits the categories, sums to 100 and lists at most five assets, largest first", async () => {
    await fund(real, "USD", "1000"); // 1000
    await fund(real, "BTC", "0.01"); // 450
    await fund(real, "ETH", "0.2"); // 300
    await fund(real, "USDT", "50"); // 50
    await fund(real, "USDC", "25"); // 25
    await fund(real, "AAPL", "1"); // 300
    const d = await loadDashboard(db, userId, "REAL", NOW);
    expect(d.totalUsd).toBe("2125");
    expect(d.topAssets.map((a) => a.symbol)).toEqual(["USD", "BTC", "ETH", "AAPL", "USDT"]);
    expect(d.categories.stocks.usd).toBe("300");
    expect(d.categories.crypto.usd).toBe("825");
    expect(d.categories.fiat.usd).toBe("1000");
    const pcts = Object.values(d.categories).map((c) => c.pct);
    expect(pcts.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("keeps demo and real apart", async () => {
    await fund(demo, "USD", "1000");
    await fund(real, "USD", "5");
    expect((await loadDashboard(db, userId, "DEMO", NOW)).totalUsd).toBe("1000");
    expect((await loadDashboard(db, userId, "REAL", NOW)).totalUsd).toBe("5");
  });

  it("counts vaulted funds as locked and shows the vault moves in the activity", async () => {
    await fund(real, "USD", "100");
    await addToVault(db, { userId, mode: "REAL", symbol: "USD", amount: "40", idempotencyKey: "v" });
    const d = await loadDashboard(db, userId, "REAL", NOW);
    expect(d).toMatchObject({ totalUsd: "100", availableUsd: "60", lockedUsd: "40" });
    expect(d.activity.map((a) => a.label)).toContain("Moved to cold storage");
  });

  it("takes real-estate principal out of Fiat and into its own slice", async () => {
    await fund(real, "USD", "1000");
    const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
    const project = await db.earnProduct.create({ data: { kind: "REAL_ESTATE", name: "H", assetId: usd.id, roiPct: "10", termDays: 30, minAmount: "250", totalUnits: 10 } });
    vi.stubEnv("SIMULATION_MODE", "true");
    await openPosition(db, { userId, mode: "REAL", productId: project.id, amount: "0", units: "2", idempotencyKey: "re", now: NOW });
    const d = await loadDashboard(db, userId, "REAL", NOW);
    expect(d.categories.realEstate).toEqual({ usd: "500", pct: 50 });
    expect(d.categories.fiat).toEqual({ usd: "500", pct: 50 });
    expect(d.totalUsd).toBe("1000");
  });

  it("shows the running signal strength and none after it ends", async () => {
    await fund(demo, "USD", "500");
    const plan = await db.signalPlan.create({ data: { name: "Gold", priceUsd: "100", durationDays: 7, strength: 80 } });
    await purchaseSignal(db, { userId, mode: "DEMO", planId: plan.id, idempotencyKey: "sg", now: NOW });
    expect((await loadDashboard(db, userId, "DEMO", NOW)).signalStrength).toEqual({ pct: 80, planName: "Gold" });
    expect((await loadDashboard(db, userId, "REAL", NOW)).signalStrength).toBeNull();
    expect((await loadDashboard(db, userId, "DEMO", new Date(NOW.getTime() + 8 * 86_400_000))).signalStrength).toBeNull();
  });
});
