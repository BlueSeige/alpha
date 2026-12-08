import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignalPlan } from "@/generated/prisma/client";
import { InsufficientFundsError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { followIdea } from "@/lib/signals/follow";
import { closeIdea, listSignalPlansAdmin, publishIdea, saveSignalPlan, type PublishIdeaInput } from "@/lib/signals/admin";
import { purchaseSignal } from "@/lib/signals/purchase";
import { activeSignal, listIdeasForBuyer } from "@/lib/signals/queries";
import { db, resetDb } from "@/test/db";
import { createFakeFeed, type FakeFeed } from "@/test/fake-feed";
import { createUser, fund, seedTestAssets, seedTestInstruments } from "@/test/fixtures";

const T0 = new Date("2026-12-07T10:00:00Z");
const DAY = 86_400_000;
let feed: FakeFeed;
let admin: string;
let userId: string;
let demo: string;
let real: string;
let plan: SignalPlan;
let n = 0;

const buy = (extra: { mode?: "DEMO" | "REAL"; key?: string; now?: Date; planId?: string; userId?: string } = {}) =>
  purchaseSignal(db, { userId: extra.userId ?? userId, mode: extra.mode ?? "DEMO", planId: extra.planId ?? plan.id, idempotencyKey: extra.key ?? `sg-${++n}`, now: extra.now ?? T0 });
const usd = async (accountId: string) =>
  (await db.balance.findFirst({ where: { accountId, bucket: "AVAILABLE", asset: { symbol: "USD" } } }))?.amount.toFixed() ?? "0";
const idea = (extra: Partial<PublishIdeaInput> = {}) =>
  publishIdea(db, {
    actorId: admin, planId: plan.id, symbol: "BTC", direction: "BUY", leverage: "5", durationSeconds: "120", takeProfit: "52000", stopLoss: "49000",
    note: "Breakout", activeHours: "24", now: T0, ...extra,
  });

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  await seedTestInstruments();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  demo = u.accountIds.DEMO;
  real = u.accountIds.REAL;
  await fund(demo, "USD", "1000");
  await fund(real, "USD", "1000");
  plan = await db.signalPlan.create({ data: { name: "Gold", priceUsd: "99.5", durationDays: 7, strength: 80 } });
  feed = createFakeFeed();
  feed.prices.set("BTCUSDT", "50000");
});
afterEach(() => vi.unstubAllEnvs());

describe("purchaseSignal", () => {
  it("debits the price from DEMO, records strength and window, and audits", async () => {
    const { purchase, replayed } = await buy();
    expect(replayed).toBe(false);
    expect(purchase).toMatchObject({ strength: 80, userId, accountId: demo });
    expect(purchase.priceUsd.toFixed()).toBe("99.5");
    expect(purchase.endsAt.getTime()).toBe(T0.getTime() + 7 * DAY);
    expect(await usd(demo)).toBe("900.5");
    expect(await db.ledgerEntry.count({ where: { type: "SIGNAL_PURCHASE" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "signal.purchase", userId } })).toBe(1);
    expect(await reconcile(db, demo)).toEqual([]);
    expect(await activeSignal(db, demo, T0)).toMatchObject({ pct: 80, planName: "Gold" });
    expect(await activeSignal(db, demo, new Date(T0.getTime() + 8 * DAY))).toBeNull();
  });

  it("refuses REAL with simulation off and allows it with simulation on", async () => {
    await expect(buy({ mode: "REAL" })).rejects.toThrow(/demo accounts/);
    expect(await usd(real)).toBe("1000");
    vi.stubEnv("SIMULATION_MODE", "true");
    await buy({ mode: "REAL" });
    expect(await usd(real)).toBe("900.5");
  });

  it("a repeat purchase of the same plan queues behind the running one", async () => {
    await buy();
    const second = await buy({ now: new Date(T0.getTime() + DAY) });
    expect(second.purchase.startsAt.getTime()).toBe(T0.getTime() + 7 * DAY);
    expect(second.purchase.endsAt.getTime()).toBe(T0.getTime() + 14 * DAY);
  });

  it("replays its own key, refuses another user's key and charges once", async () => {
    await buy({ key: "k" });
    expect((await buy({ key: "k" })).replayed).toBe(true);
    expect(await usd(demo)).toBe("900.5");
    const other = await createUser();
    await expect(buy({ key: "k", userId: other.user.id })).rejects.toThrow(/different request/);
  });

  it("refuses with insufficient funds, a disabled plan and an unknown plan", async () => {
    await db.balance.updateMany({ where: { accountId: demo }, data: { amount: "50" } });
    await expect(buy()).rejects.toBeInstanceOf(InsufficientFundsError);
    expect(await db.signalPurchase.count()).toBe(0);
    await db.signalPlan.update({ where: { id: plan.id }, data: { enabled: false } });
    await expect(buy()).rejects.toThrow(/not available/);
    await expect(buy({ planId: "nope" })).rejects.toThrow(/not available/);
  });
});

describe("followIdea", () => {
  const follow = (extra: Partial<Parameters<typeof followIdea>[2]> & { ideaId: string }) =>
    followIdea(db, feed, { userId, mode: "DEMO", stake: "100", idempotencyKey: `f-${++n}`, now: T0, ...extra });

  it("needs a running purchase of the idea's plan", async () => {
    const { id } = await idea();
    await expect(follow({ ideaId: id })).rejects.toThrow(/Buy this signal/);
    await buy();
    const { trade } = await follow({ ideaId: id });
    expect(trade).toMatchObject({ direction: "BUY", leverage: 5, durationSeconds: 120, status: "OPEN" });
    expect(trade.takeProfit?.toFixed()).toBe("52000");
    expect(trade.stopLoss?.toFixed()).toBe("49000");
  });

  it("refuses an expired purchase, an expired idea and a closed idea", async () => {
    const { id } = await idea();
    await buy();
    await expect(follow({ ideaId: id, now: new Date(T0.getTime() + 8 * DAY) })).rejects.toThrow(/no longer active/);
    const short = await idea({ activeHours: "1" });
    await expect(follow({ ideaId: short.id, now: new Date(T0.getTime() + 2 * 3_600_000) })).rejects.toThrow(/no longer active/);
    await closeIdea(db, { actorId: admin, ideaId: id, now: T0 });
    await expect(follow({ ideaId: id })).rejects.toThrow(/no longer active/);
  });

  it("a purchase of another plan does not unlock the idea, and REAL is refused with simulation off", async () => {
    const other = await db.signalPlan.create({ data: { name: "Silver", priceUsd: "10", durationDays: 7, strength: 40 } });
    await buy({ planId: other.id });
    const { id } = await idea();
    await expect(follow({ ideaId: id })).rejects.toThrow(/Buy this signal/);
    await expect(follow({ ideaId: id, mode: "REAL" })).rejects.toThrow(/demo accounts/);
  });

  it("lists ideas for the buyer's running plans only", async () => {
    await idea();
    expect(await listIdeasForBuyer(db, demo, T0)).toHaveLength(0);
    await buy();
    expect(await listIdeasForBuyer(db, demo, T0)).toHaveLength(1);
    expect(await listIdeasForBuyer(db, demo, new Date(T0.getTime() + 25 * 3_600_000))).toHaveLength(0);
  });
});

describe("signal admin", () => {
  it("validates and audits plans", async () => {
    const base = { actorId: admin, name: "Pro", description: "", priceUsd: "30", durationDays: "30", strength: "90", enabled: true };
    const { id } = await saveSignalPlan(db, base);
    await saveSignalPlan(db, { ...base, id, strength: "95" });
    expect((await db.signalPlan.findUniqueOrThrow({ where: { id } })).strength).toBe(95);
    expect(await db.auditLog.count({ where: { action: "signal_plan.save" } })).toBe(2);
    for (const bad of [{ strength: "101" }, { strength: "-1" }, { priceUsd: "0" }, { priceUsd: "1.00001" }, { durationDays: "0" }, { durationDays: "366" }, { name: " " }]) {
      await expect(saveSignalPlan(db, { ...base, ...bad })).rejects.toThrow();
    }
    await expect(saveSignalPlan(db, { ...base, actorId: userId })).rejects.toThrow();
    expect((await listSignalPlansAdmin(db, admin)).plans.length).toBeGreaterThan(0);
  });

  it("validates ideas: instrument, TP/SL relation, hours and role", async () => {
    await expect(idea({ symbol: "AAPL" })).rejects.toThrow(/tradable instrument/);
    await expect(idea({ symbol: "NOPE" })).rejects.toThrow(/tradable instrument/);
    await expect(idea({ takeProfit: "48000", stopLoss: "49000" })).rejects.toThrow(/above the stop-loss/);
    await expect(idea({ direction: "SELL", takeProfit: "52000", stopLoss: "49000" })).rejects.toThrow(/below the stop-loss/);
    await expect(idea({ activeHours: "0" })).rejects.toThrow();
    await expect(idea({ activeHours: "169" })).rejects.toThrow();
    await expect(idea({ planId: "nope" })).rejects.toThrow(/Unknown signal plan/);
    await expect(idea({ actorId: userId })).rejects.toThrow();
    expect(await db.tradeIdea.count()).toBe(0);
    await idea();
    expect(await db.auditLog.count({ where: { action: "trade_idea.publish" } })).toBe(1);
  });

  it("closing races: one wins, the other is told it is closed", async () => {
    const { id } = await idea();
    const results = await Promise.allSettled([closeIdea(db, { actorId: admin, ideaId: id }), closeIdea(db, { actorId: admin, ideaId: id })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.auditLog.count({ where: { action: "trade_idea.close" } })).toBe(1);
    await expect(closeIdea(db, { actorId: admin, ideaId: "nope" })).rejects.toThrow(/Unknown trade idea/);
  });
});
