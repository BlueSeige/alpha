import { beforeEach, describe, expect, it } from "vitest";
import type { EarnProduct } from "@/generated/prisma/client";
import { saveEarnProduct } from "@/lib/earn/admin";
import { openPosition } from "@/lib/earn/open";
import { settleMatured } from "@/lib/earn/settle";
import { loadDashboard } from "@/lib/dashboard/load";
import { reconcile } from "@/lib/ledger/reconcile";
import { db, resetDb } from "@/test/db";
import { createUser, fund, seedTestAssets } from "@/test/fixtures";

const T0 = new Date("2026-12-01T00:00:00Z");
let admin: string;
let project: EarnProduct;
let n = 0;
let buyers: { userId: string; demo: string }[] = [];

const buy = (userId: string, extra: { units?: string; amount?: string; productId?: string; key?: string } = {}) =>
  openPosition(db, {
    userId, mode: "DEMO", productId: extra.productId ?? project.id, amount: extra.amount ?? "0", units: extra.units, idempotencyKey: extra.key ?? `re-${++n}`, now: T0,
  });
const usdOf = async (accountId: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId, bucket, asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const usd = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
  buyers = [];
  for (let i = 0; i < 4; i++) {
    const u = await createUser();
    await fund(u.accountIds.DEMO, "USD", "10000");
    buyers.push({ userId: u.user.id, demo: u.accountIds.DEMO });
  }
  project = await db.earnProduct.create({
    data: { kind: "REAL_ESTATE", name: "Harbor", assetId: usd.id, roiPct: "12", termDays: 180, minAmount: "500", totalUnits: 10, unitsSold: 0 },
  });
});

describe("real-estate shares", () => {
  it("buys whole shares at the share price and counts them as sold", async () => {
    const { position } = await buy(buyers[0].userId, { units: "3" });
    expect(position.units).toBe(3);
    expect(position.principal.toFixed()).toBe("1500");
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: project.id } })).unitsSold).toBe(3);
    expect(await usdOf(buyers[0].demo, "LOCKED")).toBe("1500");
  });

  it("accepts an amount that is an exact multiple of the share price and refuses others", async () => {
    expect((await buy(buyers[0].userId, { amount: "1000" })).position.units).toBe(2);
    await expect(buy(buyers[0].userId, { amount: "750" })).rejects.toThrow(/whole number of shares/);
    await expect(buy(buyers[0].userId, { units: "1.5" })).rejects.toThrow(/whole number/);
    await expect(buy(buyers[0].userId, { units: "0" })).rejects.toThrow(/whole number/);
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: project.id } })).unitsSold).toBe(2);
  });

  it("allows exactly the last shares and refuses one more", async () => {
    await buy(buyers[0].userId, { units: "6" });
    await buy(buyers[1].userId, { units: "4" });
    await expect(buy(buyers[2].userId, { units: "1" })).rejects.toThrow(/Not enough shares/);
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: project.id } })).unitsSold).toBe(10);
    expect(await usdOf(buyers[2].demo, "LOCKED")).toBe("0");
  });

  it("cannot be oversold when buyers race for the last shares: one wins, the losers have no ledger legs", async () => {
    await buy(buyers[0].userId, { units: "5" });
    const results = await Promise.allSettled([buy(buyers[1].userId, { units: "5" }), buy(buyers[2].userId, { units: "5" }), buy(buyers[3].userId, { units: "5" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: project.id } })).unitsSold).toBe(10);
    const positions = await db.earnPosition.findMany({ where: { productId: project.id } });
    expect(positions.reduce((sum, p) => sum + (p.units ?? 0), 0)).toBe(10);
    expect(await db.ledgerEntry.count({ where: { type: "EARN_OPEN" } })).toBe(4); // two buyers x two legs
    let lockedUsers = 0;
    for (const b of buyers) {
      if ((await usdOf(b.demo, "LOCKED")) !== "0") lockedUsers += 1;
      expect(await reconcile(db, b.demo)).toEqual([]);
    }
    expect(lockedUsers).toBe(2);
  });

  it("a failed purchase (insufficient funds) does not consume shares", async () => {
    const poor = await createUser();
    await fund(poor.accountIds.DEMO, "USD", "100");
    await expect(buy(poor.user.id, { units: "2" })).rejects.toThrow();
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: project.id } })).unitsSold).toBe(0);
  });

  it("refuses a disabled project", async () => {
    await db.earnProduct.update({ where: { id: project.id }, data: { enabled: false } });
    await expect(buy(buyers[0].userId, { units: "1" })).rejects.toThrow(/not available/);
  });

  it("a replayed key does not take shares twice", async () => {
    await buy(buyers[0].userId, { units: "2", key: "dup" });
    expect((await buy(buyers[0].userId, { units: "2", key: "dup" })).replayed).toBe(true);
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: project.id } })).unitsSold).toBe(2);
  });

  it("pays principal + floor(principal x roi / 100) at maturity and keeps the shares sold", async () => {
    await buy(buyers[0].userId, { units: "3" });
    await settleMatured(db, { now: new Date(T0.getTime() + 181 * 86_400_000) });
    expect(await usdOf(buyers[0].demo, "AVAILABLE")).toBe("10180"); // 10000 + 1500 x 12%
    expect(await usdOf(buyers[0].demo, "LOCKED")).toBe("0");
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: project.id } })).unitsSold).toBe(3);
  });

  it("feeds the dashboard real-estate slice with active principal only", async () => {
    await buy(buyers[0].userId, { units: "3" });
    const data = await loadDashboard(db, buyers[0].userId, "DEMO", T0);
    expect(data.categories.realEstate.usd).toBe("1500");
    await settleMatured(db, { now: new Date(T0.getTime() + 181 * 86_400_000) });
    expect((await loadDashboard(db, buyers[0].userId, "DEMO", T0)).categories.realEstate.usd).toBe("0");
  });
});

describe("saveEarnProduct shares", () => {
  const base = (extra: Record<string, string> = {}) => ({
    actorId: admin, kind: "REAL_ESTATE", name: "P", description: "", assetSymbol: "USD", roiPct: "10", termDays: "100", cycle: "MONTHLY",
    minAmount: "100", maxAmount: "", enabled: true, sortOrder: "", totalUnits: "20", ...extra,
  });

  it("cannot lower the total below the shares already sold", async () => {
    await buy(buyers[0].userId, { units: "6" });
    await expect(saveEarnProduct(db, { ...base(), id: project.id, minAmount: "500", totalUnits: "5" })).rejects.toThrow(/already sold/);
    await saveEarnProduct(db, { ...base(), id: project.id, minAmount: "500", totalUnits: "6" });
    expect((await db.earnProduct.findUniqueOrThrow({ where: { id: project.id } })).totalUnits).toBe(6);
  });

  it("requires the shares for real estate and refuses them for other kinds", async () => {
    await expect(saveEarnProduct(db, base({ totalUnits: "" }))).rejects.toThrow(/required/);
    await expect(saveEarnProduct(db, base({ totalUnits: "0" }))).rejects.toThrow(/whole number/);
    await expect(saveEarnProduct(db, base({ kind: "STAKE", assetSymbol: "BTC" }))).rejects.toThrow(/real estate only/);
  });
});
