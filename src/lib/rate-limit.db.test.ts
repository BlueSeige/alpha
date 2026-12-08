import { beforeEach, describe, expect, it, vi } from "vitest";
import { assertRateLimit, RateLimitError } from "@/lib/rate-limit";
import { db, resetDb } from "@/test/db";

beforeEach(async () => {
  await resetDb();
});

describe("assertRateLimit", () => {
  it("lets 60 actions through and refuses the 61st", async () => {
    for (let i = 1; i <= 60; i++) await assertRateLimit(db, "action:u1", 60, 60);
    await expect(assertRateLimit(db, "action:u1", 60, 60)).rejects.toBeInstanceOf(RateLimitError);
    await expect(assertRateLimit(db, "action:u1", 60, 60)).rejects.toThrow(/too fast/);
    expect((await db.actionRateLimit.findUniqueOrThrow({ where: { key: "action:u1" } })).count).toBe(62);
  });

  it("reports a wait of at most the window", async () => {
    await assertRateLimit(db, "k", 1, 60);
    const error = await assertRateLimit(db, "k", 1, 60).catch((e) => e);
    expect(error).toBeInstanceOf(RateLimitError);
    expect(error.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(error.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it("keeps separate counters per key", async () => {
    for (let i = 0; i < 3; i++) await assertRateLimit(db, "a", 3, 60);
    await expect(assertRateLimit(db, "a", 3, 60)).rejects.toBeInstanceOf(RateLimitError);
    await expect(assertRateLimit(db, "b", 3, 60)).resolves.toBeUndefined();
  });

  it("starts a new window once the old one is over", async () => {
    for (let i = 0; i < 3; i++) await assertRateLimit(db, "w", 3, 60);
    await expect(assertRateLimit(db, "w", 3, 60)).rejects.toBeInstanceOf(RateLimitError);
    await db.$executeRaw`UPDATE "ActionRateLimit" SET "windowStart" = ("windowStart" - interval '61 seconds') WHERE "key" = 'w'`;
    await expect(assertRateLimit(db, "w", 3, 60)).resolves.toBeUndefined();
    expect((await db.actionRateLimit.findUniqueOrThrow({ where: { key: "w" } })).count).toBe(1);
  });

  it("counts concurrent calls exactly", async () => {
    const results = await Promise.allSettled(Array.from({ length: 80 }, () => assertRateLimit(db, "race", 60, 60)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(60);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(20);
    expect((await db.actionRateLimit.findUniqueOrThrow({ where: { key: "race" } })).count).toBe(80);
  });

  it("fails open when the counter cannot be used", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { $queryRaw: () => Promise.reject(new Error('relation "ActionRateLimit" does not exist')) } as unknown as typeof db;
    await expect(assertRateLimit(broken, "k", 1, 60)).resolves.toBeUndefined();
    await expect(assertRateLimit(broken, "k", 1, 60)).resolves.toBeUndefined();
  });
});
