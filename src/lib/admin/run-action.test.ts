import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock("@/lib/session", () => ({ requireAdmin: async () => ({ id: "admin-1" }) }));

import { runAdminAction } from "@/lib/admin/run-action";
import { ValidationError } from "@/lib/ledger/errors";

beforeEach(() => {
  revalidatePath.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runAdminAction", () => {
  it("reports success even if refreshing the cache fails after the change committed", async () => {
    revalidatePath.mockImplementation(() => {
      throw new Error("cache down");
    });
    await expect(runAdminAction(async () => "Balance updated")).resolves.toEqual({ ok: true, message: "Balance updated" });
  });

  it("shows known errors, and never claims nothing changed for an unknown one", async () => {
    await expect(runAdminAction(async () => { throw new ValidationError("A reason is required"); })).resolves.toEqual({ ok: false, error: "A reason is required" });
    const unknown = await runAdminAction(async () => { throw new Error("connect ECONNREFUSED"); });
    expect(unknown.ok).toBe(false);
    expect(JSON.stringify(unknown)).not.toContain("ECONNREFUSED");
    expect(JSON.stringify(unknown)).not.toContain("Nothing was changed");
  });
});
