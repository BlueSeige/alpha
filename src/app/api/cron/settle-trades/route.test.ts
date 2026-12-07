import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settleDue = vi.fn();
const refreshQuotes = vi.fn();
const feed = { name: "test" };
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/markets/feed", () => ({ getFeed: () => feed }));
vi.mock("@/lib/markets/prices", () => ({ refreshQuotes: (...args: unknown[]) => refreshQuotes(...args) }));
vi.mock("@/lib/trades/settle", () => ({ settleDue: (...args: unknown[]) => settleDue(...args) }));

import { GET } from "@/app/api/cron/settle-trades/route";

const SECRET = "a-long-enough-cron-secret-123456";
const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/settle-trades", { headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  settleDue.mockReset().mockResolvedValue({ checked: 2, closed: 1, pending: 1 });
  refreshQuotes.mockReset().mockResolvedValue(true);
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
});
