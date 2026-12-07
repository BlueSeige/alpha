import { describe, expect, it } from "vitest";
import { MAX_PROOF_BYTES, checkProofClientSide } from "@/lib/transfers/labels";

describe("MAX_PROOF_BYTES", () => {
  it("is 4 MB, under Vercel's 4.5 MB request body limit", () => {
    expect(MAX_PROOF_BYTES).toBe(4 * 1024 * 1024);
  });
});

describe("checkProofClientSide", () => {
  it("accepts each allowed type up to exactly the limit", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "application/pdf"]) {
      expect(checkProofClientSide({ size: 1, type })).toBeNull();
      expect(checkProofClientSide({ size: MAX_PROOF_BYTES, type })).toBeNull();
    }
  });
  it("refuses one byte over the limit with a friendly message", () => {
    expect(checkProofClientSide({ size: MAX_PROOF_BYTES + 1, type: "image/png" })).toBe(
      "That file is too large. Upload a PNG, JPEG, WebP or PDF up to 4 MB.",
    );
  });
  it("refuses a type that is not allowed, including an unknown one", () => {
    const message = "That file type is not accepted. Upload a PNG, JPEG, WebP or PDF up to 4 MB.";
    expect(checkProofClientSide({ size: 10, type: "text/html" })).toBe(message);
    expect(checkProofClientSide({ size: 10, type: "image/gif" })).toBe(message);
    expect(checkProofClientSide({ size: 10, type: "" })).toBe(message);
  });
});
