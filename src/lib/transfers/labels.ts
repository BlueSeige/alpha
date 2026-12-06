// Browser-safe: client components import this file, so it must not import Prisma's runtime or any Node module.
import type { TransferMethod, TransferStatus } from "@/generated/prisma/enums";

/** USD limits, as decimal strings. One place to change them. */
export const LIMITS = { minDepositUsd: "10", maxDepositUsd: "500000", minWithdrawalUsd: "10" } as const;

export const BANK_DETAILS_MIN = 10;
export const BANK_DETAILS_MAX = 1000;

export const METHOD_LABEL: Record<TransferMethod, string> = { CRYPTO: "Crypto", BANK: "Bank transfer", BUY_CRYPTO: "Buy crypto" };
export const STATUS_LABEL: Record<TransferStatus, string> = { PENDING: "Pending", COMPLETED: "Completed", DECLINED: "Declined" };

export const isMethod = (value: string): value is TransferMethod => Object.hasOwn(METHOD_LABEL, value);

export const PROVIDERS = {
  CHANGELLY: { label: "Changelly", site: "Changelly.com/buy" },
  PAYBIS: { label: "Paybis", site: "Paybis.com" },
} as const;
export type ProviderCode = keyof typeof PROVIDERS;
export const isProvider = (value: string): value is ProviderCode => Object.hasOwn(PROVIDERS, value);

/** The instructions shown for "Buy crypto". The platform only shows them; it does not integrate with the provider. */
export const buyStepsFor = (provider: ProviderCode): string[] => [
  `Go to ${PROVIDERS[provider].site}`,
  "Choose the amount you would like to deposit",
  "Choose the most suitable payment provider",
  "Paste the copied cryptocurrency address",
  "Enter the required information and follow the further instructions",
];
