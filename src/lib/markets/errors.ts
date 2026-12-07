import { LedgerError } from "@/lib/ledger/errors";

export const PRICE_UNAVAILABLE = "Price unavailable, try again in a moment";

/** No fresh server-side price: a fill is refused rather than made at an old or guessed price. */
export class PriceUnavailableError extends LedgerError {
  constructor() {
    super(PRICE_UNAVAILABLE);
  }
}
