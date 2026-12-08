import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/db", () => ({ prisma: { marker: "db" } }));
const { assertRateLimit } = vi.hoisted(() => ({ assertRateLimit: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ assertRateLimit }));

import { ValidationError } from "@/lib/ledger/errors";
import { runUserAction } from "@/lib/user-action";

beforeEach(() => {
  revalidatePath.mockReset();
  assertRateLimit.mockReset();
  assertRateLimit.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runUserAction", () => {
  it("passes the signed-in user to the action and refreshes the app layout", async () => {
    const seen: string[] = [];
    await expect(runUserAction(async (user) => { seen.push(user.id); return "Done"; })).resolves.toEqual({ ok: true, message: "Done" });
    expect(seen).toEqual(["user-1"]);
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("still reports success when the cache refresh fails after the change committed", async () => {
    revalidatePath.mockImplementation(() => { throw new Error("cache down"); });
    await expect(runUserAction(async () => "Done")).resolves.toEqual({ ok: true, message: "Done" });
  });

  it("shows known errors and hides unexpected ones", async () => {
    await expect(runUserAction(async () => { throw new ValidationError("The minimum deposit is $10.00"); })).resolves.toEqual({ ok: false, error: "The minimum deposit is $10.00" });
    const unknown = await runUserAction(async () => { throw new Error("connect ECONNREFUSED 10.0.0.1"); });
    expect(unknown).toEqual({ ok: false, error: "Something went wrong. Please try again." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("runUserAction rate limit", () => {
  it("limits 60 actions a minute per user, before the action runs", async () => {
    const run = vi.fn(async () => "Done");
    await runUserAction(run);
    expect(assertRateLimit).toHaveBeenCalledWith({ marker: "db" }, "action:user-1", 60, 60);
  });

  it("returns the polite message and never runs the action when the limit is hit", async () => {
    const actual = await vi.importActual<typeof import("@/lib/rate-limit")>("@/lib/rate-limit");
    assertRateLimit.mockRejectedValue(new actual.RateLimitError(30));
    const run = vi.fn(async () => "Done");
    await expect(runUserAction(run)).resolves.toEqual({ ok: false, error: "You are doing that too fast. Please wait a moment and try again." });
    expect(run).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
