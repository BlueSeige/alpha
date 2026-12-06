export const MODE_COOKIE = "ps_mode";

export const ACCOUNT_MODES = ["DEMO", "REAL"] as const;
export type AccountMode = (typeof ACCOUNT_MODES)[number];

/** Only the exact string "REAL" selects the real account; anything else (including tampering) is DEMO. */
export function parseMode(value: string | null | undefined): AccountMode {
  return value === "REAL" ? "REAL" : "DEMO";
}
