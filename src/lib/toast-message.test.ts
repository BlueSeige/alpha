import { describe, expect, it } from "vitest";
import { splitMessage, twoFactorErrorText } from "@/lib/toast-message";

describe("splitMessage", () => {
  it("uses a single sentence as the title", () => {
    expect(splitMessage("Card frozen.")).toEqual({ title: "Card frozen" });
    expect(splitMessage("Plan saved")).toEqual({ title: "Plan saved" });
  });

  it("moves later sentences into the description", () => {
    expect(splitMessage("BTCUSD set to 65000 USD. 2 trades closed.")).toEqual({ title: "BTCUSD set to 65000 USD", description: "2 trades closed." });
  });

  it("does not split inside a decimal number", () => {
    expect(splitMessage("Trade T-1 closed at 1.5 USD")).toEqual({ title: "Trade T-1 closed at 1.5 USD" });
  });
});

describe("twoFactorErrorText", () => {
  it("explains a reused code", () => {
    expect(twoFactorErrorText("Code already used", false)).toBe("That code was already used. Wait for the next one.");
  });

  it("explains a repeated code and a rate limit", () => {
    expect(twoFactorErrorText("Invalid code", false, { repeated: true })).toBe("That code was already used. Wait for the next one.");
    expect(twoFactorErrorText("", false, { status: 429 })).toMatch(/Too many attempts/);
  });

  it("gives a specific message for wrong codes and backup codes", () => {
    expect(twoFactorErrorText("Invalid code", false)).toMatch(/not correct/);
    expect(twoFactorErrorText(undefined, true)).toMatch(/backup code/);
  });
});
