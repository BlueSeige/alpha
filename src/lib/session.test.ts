import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, redirect, forbidden } = vi.hoisted(() => ({
  getSession: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
  forbidden: vi.fn(() => {
    throw new Error("FORBIDDEN");
  }),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect, forbidden }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

import {
  getSessionUser,
  redirectIfSignedIn,
  requireAdmin,
  requireUser,
  toSessionUser,
} from "@/lib/session";

const rawUser = {
  id: "u1",
  email: "ada@example.com",
  name: "Ada Lovelace",
  firstName: "Ada",
  lastName: "Lovelace",
  role: "USER",
  verificationStatus: "UNVERIFIED",
  plan: "STARTER",
  accountCurrency: "USD",
  suspendedAt: null,
};

describe("toSessionUser", () => {
  it("maps the Better Auth user to a narrow SessionUser", () => {
    expect(toSessionUser(rawUser)).toEqual({ ...rawUser, suspendedAt: null, twoFactorEnabled: false, popupNotices: true, planExpiresAt: null });
  });

  it("reads an ended paid plan as Starter and keeps a running or open-ended one", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    expect(toSessionUser({ ...rawUser, plan: "PRIME", planExpiresAt: "2026-12-09T00:00:00Z" }, now).plan).toBe("STARTER");
    expect(toSessionUser({ ...rawUser, plan: "PRIME", planExpiresAt: "2026-12-10T00:00:00Z" }, now).plan).toBe("STARTER");
    expect(toSessionUser({ ...rawUser, plan: "PRIME", planExpiresAt: "2026-12-11T00:00:00Z" }, now).plan).toBe("PRIME");
    expect(toSessionUser({ ...rawUser, plan: "PRIME", planExpiresAt: null }, now).plan).toBe("PRIME");
    expect(toSessionUser({ ...rawUser, plan: "PRIME", planExpiresAt: "2026-12-11T00:00:00Z" }, now).planExpiresAt).toEqual(new Date("2026-12-11T00:00:00Z"));
  });

  it("maps the two-factor and pop-up flags", () => {
    expect(toSessionUser({ ...rawUser, twoFactorEnabled: true, popupNotices: false })).toMatchObject({ twoFactorEnabled: true, popupNotices: false });
    expect(toSessionUser({ ...rawUser, twoFactorEnabled: "yes" }).twoFactorEnabled).toBe(false);
  });

  it("falls back to safe defaults for unknown or missing values", () => {
    const user = toSessionUser({ ...rawUser, role: "SUPERUSER", plan: undefined, verificationStatus: "?", accountCurrency: undefined });
    expect(user.role).toBe("USER");
    expect(user.plan).toBe("STARTER");
    expect(user.verificationStatus).toBe("UNVERIFIED");
    expect(user.accountCurrency).toBe("USD");
  });

  it("converts suspendedAt strings to Dates", () => {
    const user = toSessionUser({ ...rawUser, suspendedAt: "2026-01-02T03:04:05.000Z" });
    expect(user.suspendedAt).toEqual(new Date("2026-01-02T03:04:05.000Z"));
  });
});

describe("guards", () => {
  beforeEach(() => {
    getSession.mockReset();
    redirect.mockClear();
    forbidden.mockClear();
  });

  it("getSessionUser returns null without a session", async () => {
    getSession.mockResolvedValue(null);
    expect(await getSessionUser()).toBeNull();
  });

  it("requireUser sends visitors without a session to /login", async () => {
    getSession.mockResolvedValue(null);
    await expect(requireUser()).rejects.toThrow("REDIRECT:/login");
  });

  it("requireUser returns the user when signed in", async () => {
    getSession.mockResolvedValue({ user: rawUser });
    expect((await requireUser()).id).toBe("u1");
  });

  it("requireAdmin redirects signed-out visitors and forbids normal users", async () => {
    getSession.mockResolvedValue(null);
    await expect(requireAdmin()).rejects.toThrow("REDIRECT:/login");

    getSession.mockResolvedValue({ user: rawUser });
    await expect(requireAdmin()).rejects.toThrow("FORBIDDEN");
  });

  it("requireAdmin lets an admin through", async () => {
    getSession.mockResolvedValue({ user: { ...rawUser, role: "ADMIN" } });
    expect((await requireAdmin()).role).toBe("ADMIN");
  });

  it("does not trust a lowercase role string", async () => {
    getSession.mockResolvedValue({ user: { ...rawUser, role: "admin" } });
    await expect(requireAdmin()).rejects.toThrow("FORBIDDEN");
  });

  describe("ADMIN_REQUIRE_2FA", () => {
    afterEach(() => vi.unstubAllEnvs());
    const admin = { ...rawUser, role: "ADMIN" };

    it("sends an admin without two-factor to Security when the flag is on", async () => {
      vi.stubEnv("ADMIN_REQUIRE_2FA", "true");
      getSession.mockResolvedValue({ user: admin });
      await expect(requireAdmin()).rejects.toThrow("REDIRECT:/settings/security?required=1");
    });

    it("lets an admin with two-factor through when the flag is on", async () => {
      vi.stubEnv("ADMIN_REQUIRE_2FA", "true");
      getSession.mockResolvedValue({ user: { ...admin, twoFactorEnabled: true } });
      expect((await requireAdmin()).twoFactorEnabled).toBe(true);
    });

    it("ignores two-factor when the flag is off or not exactly true", async () => {
      getSession.mockResolvedValue({ user: admin });
      expect((await requireAdmin()).id).toBe("u1");
      vi.stubEnv("ADMIN_REQUIRE_2FA", "1");
      expect((await requireAdmin()).id).toBe("u1");
    });

    it("still forbids a normal user and redirects a visitor first", async () => {
      vi.stubEnv("ADMIN_REQUIRE_2FA", "true");
      getSession.mockResolvedValue({ user: rawUser });
      await expect(requireAdmin()).rejects.toThrow("FORBIDDEN");
      getSession.mockResolvedValue(null);
      await expect(requireAdmin()).rejects.toThrow("REDIRECT:/login");
    });
  });

  it("redirectIfSignedIn bounces signed-in users and ignores visitors", async () => {
    getSession.mockResolvedValue({ user: rawUser });
    await expect(redirectIfSignedIn()).rejects.toThrow("REDIRECT:/dashboard");
    await expect(redirectIfSignedIn("/markets")).rejects.toThrow("REDIRECT:/markets");

    getSession.mockResolvedValue(null);
    await expect(redirectIfSignedIn()).resolves.toBeUndefined();
  });
});
