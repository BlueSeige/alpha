import { describe, expect, it } from "vitest";
import { LOCKED, copyStatus, copyText, isUnlocked, markCopied } from "@/lib/transfers/copy-gate";

describe("copy gate", () => {
  it("starts locked and unlocks only for the selection that was copied", () => {
    expect(isUnlocked(LOCKED, "ETH:ERC20")).toBe(false);
    const gate = markCopied("ETH:ERC20");
    expect(isUnlocked(gate, "ETH:ERC20")).toBe(true);
  });

  it("locks again when the token, network, country or provider changes", () => {
    const gate = markCopied("CRYPTO:USDT:ERC20:");
    expect(isUnlocked(gate, "CRYPTO:USDT:TRC20:")).toBe(false);
    expect(isUnlocked(gate, "BUY_CRYPTO:USDT:ERC20:PAYBIS")).toBe(false);
    expect(isUnlocked(gate, "CRYPTO:USDT:ERC20:")).toBe(true);
  });

  it("never unlocks without a selection", () => {
    expect(isUnlocked(markCopied(null), null)).toBe(false);
    expect(isUnlocked(markCopied("x"), null)).toBe(false);
  });

  it("shows copied or failed only for the value that was copied, never for a new address", () => {
    expect(copyStatus(null, "0xabc")).toBe("idle");
    expect(copyStatus({ value: "0xabc", ok: true }, "0xabc")).toBe("copied");
    expect(copyStatus({ value: "0xabc", ok: false }, "0xabc")).toBe("failed");
    expect(copyStatus({ value: "0xabc", ok: true }, "0xdef")).toBe("idle");
    expect(copyStatus({ value: "0xabc", ok: false }, "0xdef")).toBe("idle");
  });

  it("reports a failed copy instead of throwing when the clipboard is unavailable", async () => {
    expect(await copyText("0xabc")).toBe(false);
  });
});
