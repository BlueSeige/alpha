import { Prisma } from "@/generated/prisma/client";
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { parseAmount, requirePositive, toDecimal } from "@/lib/ledger/decimal";

describe("amounts", () => {
  it("parses plain decimal strings exactly", () => {
    expect(parseAmount("0.1", 8).plus("0.2").toFixed()).toBe("0.3");
    expect(parseAmount("-12.5", 4).toFixed()).toBe("-12.5");
    expect(toDecimal(new Prisma.Decimal("3")).toFixed()).toBe("3");
  });

  it.each(["1e3", "", " ", "abc", "1,000", "1.", ".5", "--1", "NaN", "Infinity", "0x10"])("rejects %j", (bad) => {
    expect(() => toDecimal(bad)).toThrow(ValidationError);
  });

  it("rejects zero, negative zero and too many decimals for the scale", () => {
    expect(() => parseAmount("0", 8)).toThrow(/zero/);
    expect(() => parseAmount("-0", 8)).toThrow(/zero/);
    expect(() => parseAmount("0.000000001", 8)).toThrow(/decimal places/);
    expect(parseAmount("0.00000001", 8).toFixed()).toBe("0.00000001");
  });

  it("rejects absurdly large values", () => {
    expect(() => parseAmount("1000000000000000000", 4)).toThrow(/too large/);
    expect(parseAmount("999999999999999999", 4).toFixed()).toBe("999999999999999999");
  });

  it("requirePositive refuses zero and negatives", () => {
    expect(requirePositive("5").toFixed()).toBe("5");
    expect(() => requirePositive("-5")).toThrow(/greater than zero/);
    expect(() => requirePositive("0")).toThrow(/greater than zero/);
  });
});
