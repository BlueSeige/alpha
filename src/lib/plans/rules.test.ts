import { describe, expect, it } from "vitest";
import { assertPlan, effectivePlan, PRIME_REQUIRED } from "@/lib/plans/rules";
import { isPlanCode } from "@/lib/plans/labels";
import { planLabel } from "@/lib/user-display";
import type { Db } from "@/lib/ledger/types";

const NOW = new Date("2026-12-10T00:00:00Z");
const dbWith = (user: { plan: "STARTER" | "PRIME"; planExpiresAt: Date | null } | null) => ({ user: { findUnique: async () => user } }) as unknown as Db;

describe("effectivePlan", () => {
  it("Starter is always Starter", () => {
    expect(effectivePlan("STARTER", null, NOW)).toBe("STARTER");
    expect(effectivePlan("STARTER", new Date("2030-01-01"), NOW)).toBe("STARTER");
  });

  it("Prime reverts to Starter at and after its end date, not before", () => {
    expect(effectivePlan("PRIME", new Date("2026-12-10T00:00:01Z"), NOW)).toBe("PRIME");
    expect(effectivePlan("PRIME", new Date("2026-12-10T00:00:00Z"), NOW)).toBe("STARTER");
    expect(effectivePlan("PRIME", new Date("2026-01-01T00:00:00Z"), NOW)).toBe("STARTER");
  });

  it("Prime with no end date never expires", () => {
    expect(effectivePlan("PRIME", null, NOW)).toBe("PRIME");
  });
});

describe("assertPlan", () => {
  it("lets everyone through for Starter", async () => {
    await expect(assertPlan(dbWith(null), "u", "STARTER", NOW)).resolves.toBeUndefined();
  });

  it("requires a running Prime plan", async () => {
    await expect(assertPlan(dbWith({ plan: "PRIME", planExpiresAt: null }), "u", "PRIME", NOW)).resolves.toBeUndefined();
    await expect(assertPlan(dbWith({ plan: "PRIME", planExpiresAt: new Date("2027-01-01") }), "u", "PRIME", NOW)).resolves.toBeUndefined();
    await expect(assertPlan(dbWith({ plan: "PRIME", planExpiresAt: new Date("2026-12-09") }), "u", "PRIME", NOW)).rejects.toThrow(PRIME_REQUIRED);
    await expect(assertPlan(dbWith({ plan: "STARTER", planExpiresAt: null }), "u", "PRIME", NOW)).rejects.toThrow(PRIME_REQUIRED);
    await expect(assertPlan(dbWith(null), "u", "PRIME", NOW)).rejects.toThrow(PRIME_REQUIRED);
  });
});

describe("plan labels", () => {
  it("knows Starter and Prime only", () => {
    expect(isPlanCode("PRIME")).toBe(true);
    expect(isPlanCode("STARTER")).toBe(true);
    expect(isPlanCode("GOLD")).toBe(false);
    expect(planLabel("PRIME")).toBe("Prime");
    expect(planLabel("STARTER")).toBe("Starter");
  });
});
