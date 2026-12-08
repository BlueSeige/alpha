// Browser-safe: client components import this file.
export const PLATFORM_PRODUCT_DEMO_ONLY = "This product is only available on demo accounts";

/** Muted captions that always sit next to platform-set numbers. */
export const CAPTIONS = {
  rates: "Fixed return set by the platform. Simulated: no real investment backs it.",
  statistics: "Statistics entered by the platform for demonstration. Simulated.",
  cards: "Display only. This card cannot make payments.",
  stocks: "Indicative price. Simulated holding: no real shares are bought.",
} as const;

export const EARN_KINDS = ["STAKE", "MINING", "REAL_ESTATE", "COPY"] as const;
export type EarnKindName = (typeof EARN_KINDS)[number];

/** Browser-safe captions and the user route of each kind. `noun` is the singular, `plural` the list name. */
export const EARN_KIND_INFO: Record<EarnKindName, { label: string; noun: string; plural: string; route: string; productNoun: string }> = {
  STAKE: { label: "Stake", noun: "staking", plural: "stakings", route: "/earn/stake", productNoun: "pool" },
  MINING: { label: "Mining", noun: "mining", plural: "minings", route: "/earn/mining", productNoun: "pool" },
  REAL_ESTATE: { label: "Real Estate", noun: "investment", plural: "investments", route: "/earn/real-estate", productNoun: "project" },
  COPY: { label: "Copy trading", noun: "copy", plural: "copies", route: "/earn/copy-trading", productNoun: "expert" },
};

export const parseEarnKind = (value: string | null | undefined): EarnKindName | undefined =>
  EARN_KINDS.find((kind) => kind === (value ?? "").trim().toUpperCase().replace("-", "_"));

export const CYCLES = ["DAILY", "WEEKLY", "MONTHLY"] as const;
export const CYCLE_LABEL: Record<(typeof CYCLES)[number], string> = { DAILY: "Daily", WEEKLY: "Weekly", MONTHLY: "Monthly" };

export const POSITION_STATUS_LABEL = { ACTIVE: "Active", CLOSED: "Closed" } as const;

export const EARN_NO_EXIT = "A position cannot be closed early. The principal and the return are paid when the term ends.";
export const POSITION_CLOSED = "This position is already closed";

/** Plain-language text of the "How it works" tabs. */
export const HOW_IT_WORKS: Record<EarnKindName, string[]> = {
  STAKE: [
    "Pick a pool, choose an amount between its minimum and maximum, and stake it. The amount leaves your available balance and stays locked for the length of the term.",
    "Each pool shows a fixed return for the whole term. When the term ends, your amount and the return are paid back to your available balance automatically. There is no daily payout.",
    "A stake cannot be closed early by you. If an administrator closes a position early, your original amount is returned without the return.",
    CAPTIONS.rates,
  ],
  MINING: [
    "Choose a mining pool and an amount between its minimum and maximum. The amount is locked for the length of the contract and counts towards your hashrate figure.",
    "Each pool shows a fixed return for the whole contract. When it ends, your amount and the return are paid back to your available balance automatically.",
    "Hashrate is a display figure only. A contract cannot be closed early by you. If an administrator closes one early, your original amount is returned without the return.",
    CAPTIONS.rates,
  ],
  REAL_ESTATE: [
    "Each project is split into shares of a fixed price. Choose how many shares to buy, within the project's limits. The amount leaves your available balance and stays locked until the term ends.",
    "Each project shows a fixed return for the whole term. When the term ends, your amount and the return are paid to your available balance automatically. A project closes to new investors when its shares are sold out.",
    "An investment cannot be closed early by you. If an administrator closes one early, your original amount is returned without the return.",
    CAPTIONS.rates,
  ],
  COPY: [
    "Pick an expert and copy them with an amount at or above their minimum. The amount stays locked while you copy. Copying needs a Prime plan.",
    "Each result the platform enters for an expert (a percent of the amount) applies to the copies that started before it. Results are entered by hand for demonstration; no real trades are placed.",
    "You can stop copying at any time. You get your amount back plus the results so far, minus the expert's profit share on any profit. A total loss pays nothing back.",
    CAPTIONS.statistics,
  ],
};

export const COPY_NEEDS_PRIME = "Copy trading needs a Prime plan.";

/** Shares still on offer, or null when the project has no cap. */
export const unitsLeft = (totalUnits: number | null, unitsSold: number): number | null => (totalUnits === null ? null : Math.max(totalUnits - unitsSold, 0));

/** The first letters of a name, for the initial avatars. */
export const initialsOf = (name: string): string => {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? (words[1]?.[0] ?? "") : "")).toUpperCase();
};

/** 1200 -> "1.2K". */
export const compactCount = (n: number): string => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}K` : String(n));
