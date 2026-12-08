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
export const COPY_NOT_OPEN = "Copy trading is not open yet";
export const POSITION_CLOSED = "This position is already closed";

/** Plain-language text of the "How it works" tabs. */
export const HOW_IT_WORKS: Record<"STAKE" | "MINING", string[]> = {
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
};
