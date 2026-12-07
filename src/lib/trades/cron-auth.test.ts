import { describe, expect, it } from "vitest";
import { isCronAuthorized } from "@/lib/trades/cron-auth";

const SECRET = "s3cret-value-of-32-characters-xx";

describe("isCronAuthorized", () => {
  it("accepts exactly Bearer and the secret", () => {
    expect(isCronAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it("refuses a missing, wrong or differently formatted header", () => {
    for (const header of [null, "", SECRET, `bearer ${SECRET}`, `Bearer ${SECRET}x`, `Bearer ${SECRET.slice(0, -1)}`, "Bearer "]) {
      expect(isCronAuthorized(header, SECRET), String(header)).toBe(false);
    }
  });

  it("fails closed when the secret is unset or too short", () => {
    expect(isCronAuthorized("Bearer ", undefined)).toBe(false);
    expect(isCronAuthorized("Bearer ", "")).toBe(false);
    expect(isCronAuthorized("Bearer short", "short")).toBe(false);
  });
});
