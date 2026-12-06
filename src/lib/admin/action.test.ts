import { describe, expect, it } from "vitest";
import { z } from "zod";
import { RestrictedError } from "@/lib/admin/errors";
import { toActionError } from "@/lib/admin/action";
import { InsufficientFundsError, NotAdminError, ValidationError } from "@/lib/ledger/errors";

describe("toActionError", () => {
  it("passes ledger and restriction messages through", () => {
    expect(toActionError(new ValidationError("A reason is required"))).toBe("A reason is required");
    expect(toActionError(new InsufficientFundsError("USD", "AVAILABLE", "5"))).toBe("Insufficient available USD balance");
    expect(toActionError(new NotAdminError())).toBe("Administrator access required");
    expect(toActionError(new RestrictedError("SUSPENDED", "chargeback"))).toBe("Your account is suspended: chargeback");
    expect(toActionError(new RestrictedError("WITHDRAWALS_LOCKED", "review"))).toBe("Withdrawals are locked: review");
    expect(toActionError(new RestrictedError("TRADING_LOCKED", "review"))).toBe("Trading is locked: review");
  });
  it("uses the first zod issue", () => {
    const result = z.object({ a: z.string().min(2, "too short") }).safeParse({ a: "x" });
    expect(toActionError(result.error)).toBe("too short");
  });
  it("returns null for unknown errors so they are logged, not shown", () => {
    expect(toActionError(new Error("connect ECONNREFUSED 127.0.0.1:5432"))).toBeNull();
    expect(toActionError("boom")).toBeNull();
  });
});
