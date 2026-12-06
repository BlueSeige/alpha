import { describe, expect, it } from "vitest";
import { keyOf, oneOf, text } from "@/lib/admin/form";

describe("form helpers", () => {
  it("text returns a string for present and missing fields", () => {
    const fd = new FormData();
    fd.set("a", "x");
    expect(text(fd, "a")).toBe("x");
    expect(text(fd, "missing")).toBe("");
  });
  it("oneOf accepts only listed values", () => {
    expect(oneOf("REAL", ["REAL", "DEMO"] as const)).toBe("REAL");
    expect(oneOf("real", ["REAL", "DEMO"] as const)).toBeUndefined();
    expect(oneOf(undefined, ["REAL"] as const)).toBeUndefined();
    expect(oneOf("__proto__", ["REAL"] as const)).toBeUndefined();
  });
  it("keyOf is null for an empty key", () => {
    const fd = new FormData();
    expect(keyOf(fd)).toBeNull();
    fd.set("idempotencyKey", "k1");
    expect(keyOf(fd)).toBe("k1");
  });
});
