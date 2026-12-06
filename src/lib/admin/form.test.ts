import { describe, expect, it } from "vitest";
import { confirmMessage, keyOf, oneOf, text } from "@/lib/admin/form";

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

describe("confirmMessage", () => {
  const fd = new FormData();
  fd.set("action", "SET");
  fd.set("symbol", "USD");
  fd.set("amount", "50");

  it("always arms when there is no condition, and fills {fields} from the form", () => {
    expect(confirmMessage({ message: "Set {symbol} to {amount}?" }, fd)).toBe("Set USD to 50?");
  });
  it("arms only when the condition field matches", () => {
    const spec = { message: "Sure?", when: { field: "action", equals: "SET" } };
    expect(confirmMessage(spec, fd)).toBe("Sure?");
    expect(confirmMessage({ ...spec, when: { field: "action", equals: "ADD" } }, fd)).toBeNull();
  });
  it("is null with no spec, and a missing field fills as empty text", () => {
    expect(confirmMessage(undefined, fd)).toBeNull();
    expect(confirmMessage({ message: "x{nope}y" }, fd)).toBe("xy");
  });
});
