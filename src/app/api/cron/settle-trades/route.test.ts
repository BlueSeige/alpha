import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settleDue = vi.fn();
const settleMatured = vi.fn();
const refreshQuotes = vi.fn();
const feed = { name: "test" };
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => feed }));
vi.mock("@/lib/markets/prices", () => ({ refreshQuotes: (...args: unknown[]) => refreshQuotes(...args) }));
vi.mock("@/lib/earn/settle", () => ({ settleMatured: (...args: unknown[]) => settleMatured(...args) }));
vi.mock("@/lib/trades/settle", () => ({ settleDue: (...args: unknown[]) => settleDue(...args) }));

import { GET } from "@/app/api/cron/settle-trades/route";

const SECRET = "a-long-enough-cron-secret-123456";
const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/settle-trades", { headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  settleDue.mockReset().mockResolvedValue({ checked: 2, closed: 1, pending: 1 });
  refreshQuotes.mockReset().mockResolvedValue(true);
  settleMatured.mockReset().mockResolvedValue({ checked: 0, settled: 0, skipped: 0, failed: 0 });
  process.env.CRON_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.CRON_SECRET;
  feed.name = "test";
});

describe("GET /api/cron/settle-trades", () => {
  it("refuses a missing or wrong secret with 401 and settles nothing", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(settleDue).not.toHaveBeenCalled();
    expect(refreshQuotes).not.toHaveBeenCalled();
  });

  it("refuses everything when CRON_SECRET is not configured", async () => {
    delete process.env.CRON_SECRET;
    expect((await call("Bearer ")).status).toBe(401);
    expect((await call("Bearer undefined")).status).toBe(401);
    expect(settleDue).not.toHaveBeenCalled();
  });

  it("settles due trades with the right secret and reports the counts", async () => {
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ checked: 2, closed: 1, pending: 1 });
    expect(settleDue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "test" }), { limit: 100 });
  });

  it("in simulation the sweep runs with the simulation feed", async () => {
    feed.name = "simulation";
    expect((await call(`Bearer ${SECRET}`)).status).toBe(200);
    expect(settleDue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "simulation" }), { limit: 100 });
    expect(refreshQuotes).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "simulation" }));
  });

  it("settles matured earn positions after the trades and leaves the response unchanged when none were checked", async () => {
    const order: string[] = [];
    settleDue.mockImplementation(async () => { order.push("trades"); return { checked: 2, closed: 1, pending: 1 }; });
    settleMatured.mockImplementation(async () => { order.push("earn"); return { checked: 0, settled: 0, skipped: 0, failed: 0 }; });
    const response = await call(`Bearer ${SECRET}`);
    expect(await response.json()).toEqual({ checked: 2, closed: 1, pending: 1 });
    expect(settleMatured).toHaveBeenCalledWith(expect.anything(), { limit: 100 });
    expect(order).toEqual(["trades", "earn"]);
  });

  it("adds an earn key when something was checked", async () => {
    settleMatured.mockResolvedValue({ checked: 3, settled: 2, skipped: 1, failed: 0 });
    expect(await (await call(`Bearer ${SECRET}`)).json()).toEqual({ checked: 2, closed: 1, pending: 1, earn: { checked: 3, settled: 2, skipped: 1, failed: 0 } });
  });

  it("an earn failure never hides the trade result", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    settleMatured.mockRejectedValue(new Error("earn broke"));
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ checked: 2, closed: 1, pending: 1 });
  });

  it("does not settle earn positions for an unauthorised caller", async () => {
    await call("Bearer wrong");
    expect(settleMatured).not.toHaveBeenCalled();
  });
});
