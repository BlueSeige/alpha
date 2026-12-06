import { describe, expect, it } from "vitest";
import { ASSET_NETWORKS, NETWORKS, isAllowedPair } from "@/lib/wallets/networks";

const ETH_ADDRESS = `0x${"ab".repeat(20)}`;
const BTC_BECH32 = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const BTC_LEGACY = "1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2";
const TRON = "TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE";

describe("network address validators", () => {
  it("accepts well-formed addresses", () => {
    expect(NETWORKS.ERC20.validate(ETH_ADDRESS)).toBe(true);
    expect(NETWORKS.BEP20.validate(ETH_ADDRESS)).toBe(true);
    expect(NETWORKS.BITCOIN.validate(BTC_BECH32)).toBe(true);
    expect(NETWORKS.BITCOIN.validate(BTC_LEGACY)).toBe(true);
    expect(NETWORKS.TRC20.validate(TRON)).toBe(true);
  });

  it("rejects malformed addresses and addresses for the wrong network", () => {
    expect(NETWORKS.ERC20.validate("0x123")).toBe(false);
    expect(NETWORKS.ERC20.validate(` ${ETH_ADDRESS}`)).toBe(false);
    expect(NETWORKS.ERC20.validate(BTC_BECH32)).toBe(false);
    expect(NETWORKS.BITCOIN.validate(ETH_ADDRESS)).toBe(false);
    expect(NETWORKS.TRC20.validate(ETH_ADDRESS)).toBe(false);
    expect(NETWORKS.ERC20.validate("")).toBe(false);
  });

  it("only allows the documented asset and network pairs", () => {
    expect(ASSET_NETWORKS.USDT).toEqual(["ERC20", "TRC20", "BEP20"]);
    expect(isAllowedPair("ETH", "ERC20")).toBe(true);
    expect(isAllowedPair("BTC", "BITCOIN")).toBe(true);
    expect(isAllowedPair("USDC", "TRC20")).toBe(false);
    expect(isAllowedPair("BTC", "ERC20")).toBe(false);
    expect(isAllowedPair("XRP", "ERC20")).toBe(false);
  });
});
