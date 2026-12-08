import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { wholePercentages } from "@/lib/dashboard/load";

const d = (...values: string[]) => values.map((value) => new Prisma.Decimal(value));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe("wholePercentages", () => {
  it("returns zeros for an empty portfolio", () => {
    expect(wholePercentages(d("0", "0", "0", "0"))).toEqual([0, 0, 0, 0]);
    expect(wholePercentages([])).toEqual([]);
  });

  it("gives 100 to a single slice", () => {
    expect(wholePercentages(d("50", "0", "0", "0"))).toEqual([100, 0, 0, 0]);
  });

  it("always sums to 100 using the largest remainder", () => {
    expect(wholePercentages(d("1", "1", "1"))).toEqual([34, 33, 33]);
    expect(sum(wholePercentages(d("1", "2", "4", "8")))).toBe(100);
    expect(sum(wholePercentages(d("0.0001", "99999.9999", "3.3333", "1")))).toBe(100);
    expect(wholePercentages(d("170", "830"))).toEqual([17, 83]);
  });
});
