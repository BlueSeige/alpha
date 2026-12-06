import { beforeEach, describe, expect, it, vi } from "vitest";

const { set, revalidatePath, requireUser } = vi.hoisted(() => ({
  set: vi.fn(),
  revalidatePath: vi.fn(),
  requireUser: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ set }) }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/session", () => ({ requireUser }));

import { setAccountMode } from "@/actions/mode";

describe("setAccountMode", () => {
  beforeEach(() => {
    set.mockClear();
    revalidatePath.mockClear();
    requireUser.mockReset();
    requireUser.mockResolvedValue({ id: "u1" });
  });

  it("stores REAL in an httpOnly cookie and refreshes the layout", async () => {
    await setAccountMode("REAL");
    expect(set).toHaveBeenCalledWith(
      "ps_mode",
      "REAL",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("treats anything else as DEMO", async () => {
    await setAccountMode("garbage");
    expect(set).toHaveBeenCalledWith("ps_mode", "DEMO", expect.any(Object));
  });

  it("requires a signed-in user before touching the cookie", async () => {
    requireUser.mockRejectedValue(new Error("REDIRECT:/login"));
    await expect(setAccountMode("REAL")).rejects.toThrow("REDIRECT:/login");
    expect(set).not.toHaveBeenCalled();
  });
});
