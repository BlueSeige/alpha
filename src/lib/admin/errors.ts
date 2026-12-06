import type { RestrictionKind } from "@/generated/prisma/enums";
import { LedgerError } from "@/lib/ledger/errors";

const TEXT: Record<RestrictionKind, string> = {
  SUSPENDED: "Your account is suspended",
  WITHDRAWALS_LOCKED: "Withdrawals are locked",
  TRADING_LOCKED: "Trading is locked",
};

export class RestrictedError extends LedgerError {
  constructor(
    readonly kind: RestrictionKind,
    readonly reason: string,
  ) {
    super(`${TEXT[kind]}: ${reason}`);
  }
}
