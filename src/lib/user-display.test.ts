import { describe, expect, it } from "vitest";
import {
  accountLabelFor,
  badgeCount,
  fullName,
  initials,
  planLabel,
  showVerifiedBadge,
  toShellUser,
} from "@/lib/user-display";

describe("initials", () => {
  it("uses the first letter of each name, uppercased", () => {
    expect(initials("Prime", "Hedge")).toBe("PH");
    expect(initials("  ada ", "lovelace")).toBe("AL");
    expect(initials("Émile", "Zola")).toBe("ÉZ");
  });

  it("copes with missing names", () => {
    expect(initials("Ada", "")).toBe("A");
    expect(initials("", "")).toBe("?");
  });

  it("does not split emoji", () => {
    expect(initials("😀 Sam", "Lee")).toBe("😀L");
  });
});

describe("labels", () => {
  it("builds the full name", () => {
    expect(fullName({ firstName: "Prime", lastName: "Hedge" })).toBe("Prime Hedge");
    expect(fullName({ firstName: "", lastName: "" })).toBe("Account");
  });

  it("labels admins and normal users differently", () => {
    expect(accountLabelFor("ADMIN")).toBe("Admin account");
    expect(accountLabelFor("USER")).toBe("Standard account");
  });

  it("names the plan", () => {
    expect(planLabel("STARTER")).toBe("Starter");
  });

  it("shows the verified badge only when verified", () => {
    expect(showVerifiedBadge("VERIFIED")).toBe(true);
    expect(showVerifiedBadge("PENDING")).toBe(false);
    expect(showVerifiedBadge("UNVERIFIED")).toBe(false);
  });
});

describe("badgeCount", () => {
  it("hides the badge for zero or invalid counts and caps at 99+", () => {
    expect(badgeCount(0)).toBeNull();
    expect(badgeCount(-3)).toBeNull();
    expect(badgeCount(Number.NaN)).toBeNull();
    expect(badgeCount(5)).toBe("5");
    expect(badgeCount(99)).toBe("99");
    expect(badgeCount(100)).toBe("99+");
  });
});

describe("toShellUser", () => {
  it("passes only what the shell needs, never the email or suspension state", () => {
    const shell = toShellUser({
      id: "u1",
      email: "secret@example.com",
      name: "Ada Lovelace",
      firstName: "Ada",
      lastName: "Lovelace",
      role: "USER",
      verificationStatus: "UNVERIFIED",
      plan: "STARTER",
      accountCurrency: "USD",
      suspendedAt: null,
      twoFactorEnabled: false,
      popupNotices: true,
      planExpiresAt: null,
    });
    expect(Object.keys(shell).sort()).toEqual(
      ["accountCurrency", "firstName", "lastName", "plan", "role", "verificationStatus"],
    );
  });
});
