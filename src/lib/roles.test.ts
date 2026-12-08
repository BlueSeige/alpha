import { describe, expect, it } from "vitest";
import { isAdmin, toPlan, toRole, toVerificationStatus } from "@/lib/roles";

describe("roles", () => {
  it("accepts the known roles and falls back to USER for anything else", () => {
    expect(toRole("ADMIN")).toBe("ADMIN");
    expect(toRole("USER")).toBe("USER");
    expect(toRole("admin")).toBe("USER");
    expect(toRole("SUPERUSER")).toBe("USER");
    expect(toRole(undefined)).toBe("USER");
    expect(toRole(null)).toBe("USER");
  });

  it("only treats the exact string ADMIN as admin", () => {
    expect(isAdmin("ADMIN")).toBe(true);
    expect(isAdmin("admin")).toBe(false);
    expect(isAdmin("USER")).toBe(false);
    expect(isAdmin(undefined)).toBe(false);
  });

  it("falls back to UNVERIFIED and STARTER for unknown values", () => {
    expect(toVerificationStatus("VERIFIED")).toBe("VERIFIED");
    expect(toVerificationStatus("PENDING")).toBe("PENDING");
    expect(toVerificationStatus("verified")).toBe("UNVERIFIED");
    expect(toVerificationStatus(undefined)).toBe("UNVERIFIED");
    expect(toPlan("STARTER")).toBe("STARTER");
    expect(toPlan("GOLD")).toBe("STARTER");
    expect(toPlan("PRIME")).toBe("PRIME");
    expect(toPlan("prime")).toBe("STARTER");
  });
});
