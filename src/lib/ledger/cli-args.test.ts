import { describe, expect, it } from "vitest";
import { parseCreditArgs } from "@/lib/ledger/cli-args";

const ok = ["--email", "A@Example.com", "--mode", "real", "--asset", "usd", "--amount", "1000", "--reason", "demo funding"];

describe("parseCreditArgs", () => {
  it("normalises email, mode and asset", () => {
    expect(parseCreditArgs(ok)).toEqual({ email: "a@example.com", mode: "REAL", asset: "USD", amount: "1000", reason: "demo funding" });
  });

  it("requires every option", () => {
    for (const flag of ["--email", "--mode", "--asset", "--amount", "--reason"]) {
      const i = ok.indexOf(flag);
      const argv = [...ok.slice(0, i), ...ok.slice(i + 2)];
      expect(() => parseCreditArgs(argv), flag).toThrow(/Usage/);
    }
  });

  it("rejects an unknown mode", () => {
    expect(() => parseCreditArgs(ok.map((v) => (v === "real" ? "LIVE" : v)))).toThrow(/mode/i);
  });
});
