import { describe, expect, it } from "vitest";
import { commissionOf, maskName } from "@/lib/referrals";

describe("commissionOf", () => {
  it("floors to cents and never rounds up", () => {
    expect(commissionOf("49", "10").toFixed()).toBe("4.9");
    expect(commissionOf("49.99", "10").toFixed()).toBe("4.99"); // 4.999
    expect(commissionOf("10", "0.5").toFixed()).toBe("0.05");
    expect(commissionOf("0.99", "10").toFixed()).toBe("0.09"); // 0.099
  });

  it("is zero at a zero rate or a tiny price", () => {
    expect(commissionOf("49", "0").toFixed()).toBe("0");
    expect(commissionOf("0.05", "10").toFixed()).toBe("0");
  });
});

describe("maskName", () => {
  it("shows the first letter, three stars and the last initial", () => {
    expect(maskName("ada", "lovelace")).toBe("A*** L.");
    expect(maskName(" Émile ", "Zola")).toBe("É*** Z.");
  });

  it("copes with a missing last name or no name at all", () => {
    expect(maskName("Ada", "")).toBe("A***");
    expect(maskName("", "")).toBe("Member");
    expect(maskName("  ", "  ")).toBe("Member");
  });

  it("never reveals more than the two initials", () => {
    expect(maskName("Christopher", "Montgomery")).not.toMatch(/hristopher|ontgomery/);
  });
});
