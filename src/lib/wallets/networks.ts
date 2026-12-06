export type NetworkCode = "ERC20" | "BEP20" | "TRC20" | "BITCOIN";

const EVM = /^0x[a-fA-F0-9]{40}$/;
const TRON = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const BITCOIN = /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;

export const NETWORKS: Record<NetworkCode, { label: string; validate: (address: string) => boolean }> = {
  ERC20: { label: "Erc20", validate: (a) => EVM.test(a) },
  BEP20: { label: "Bep20", validate: (a) => EVM.test(a) },
  TRC20: { label: "Trc20", validate: (a) => TRON.test(a) },
  BITCOIN: { label: "Bitcoin", validate: (a) => BITCOIN.test(a) },
};

/** Crypto deposits exist for these assets only (as in the reference platform). Extend here to add more. */
export const ASSET_NETWORKS: Record<string, NetworkCode[]> = {
  ETH: ["ERC20"],
  BTC: ["BITCOIN"],
  USDT: ["ERC20", "TRC20", "BEP20"],
  USDC: ["ERC20", "BEP20"],
};

export function isAllowedPair(symbol: string, network: string): boolean {
  return (ASSET_NETWORKS[symbol] as string[] | undefined)?.includes(network) ?? false;
}
