import { describe, expect, it } from "vitest";
import { formatDateTime, formatUsd } from "@/lib/admin/format";

describe("format", () => {
  it("formats a date in UTC without a locale", () => {
    expect(formatDateTime(new Date("2026-12-06T14:05:59.000Z"))).toBe("2026-12-06 14:05");
  });
  it("formats a USD decimal string", () => {
    expect(formatUsd("4526.2209")).toBe("$4,526.2209");
    expect(formatUsd("0")).toBe("$0.00");
  });
});
