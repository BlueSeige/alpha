import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const settleUserLazily = vi.fn();
const pricePayload = vi.fn();
vi.mock("@/lib/session", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/mode-server", () => ({ getAccountMode: async () => "REAL" }));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => ({ name: "stub" }) }));
vi.mock("@/lib/markets/prices", () => ({ refreshQuotes: async () => true }));
vi.mock("@/lib/trades/settle", () => ({ settleUserLazily: (...args: unknown[]) => settleUserLazily(...args) }));
vi.mock("@/lib/trades/queries", () => ({ pricePayload: (...args: unknown[]) => pricePayload(...args) }));

import { GET } from "@/app/api/prices/route";

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  getSessionUser.mockReset();
  settleUserLazily.mockReset().mockResolvedValue(undefined);
  pricePayload.mockReset().mockResolvedValue({ at: "x", instruments: {}, trades: {}, openIds: [] });
});

describe("GET /api/prices", () => {
  it("needs a signed-in, non-suspended user", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: new Date() });
    expect((await GET()).status).toBe(401);
    expect(pricePayload).not.toHaveBeenCalled();
  });

  it("settles the caller's due trades and returns prices for the active mode, uncached", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(settleUserLazily).toHaveBeenCalledWith(expect.anything(), expect.anything(), "u");
    expect(pricePayload).toHaveBeenCalledWith(expect.anything(), "u", "REAL");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ feed: "stub", simulation: false, openIds: [] });
  });

  it("reports the simulation flag when the switch is on", async () => {
    vi.stubEnv("SIMULATION_MODE", "true");
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    expect(await (await GET()).json()).toMatchObject({ simulation: true });
  });
});
