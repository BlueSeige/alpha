import { describe, expect, it } from "vitest";
import { isKycDocType, isKycSide, requiredSides } from "@/lib/kyc/labels";

describe("kyc labels", () => {
  it("a passport needs a photo page and a selfie, the others also need the back", () => {
    expect(requiredSides("PASSPORT")).toEqual(["FRONT", "SELFIE"]);
    expect(requiredSides("ID_CARD")).toEqual(["FRONT", "BACK", "SELFIE"]);
    expect(requiredSides("DRIVING_LICENCE")).toEqual(["FRONT", "BACK", "SELFIE"]);
  });

  it("recognises only the known document types and sides", () => {
    expect(isKycDocType("PASSPORT")).toBe(true);
    expect(isKycDocType("passport")).toBe(false);
    expect(isKycDocType("VISA")).toBe(false);
    expect(isKycSide("SELFIE")).toBe(true);
    expect(isKycSide("TOP")).toBe(false);
  });
});
