/** Every ledger value is in USD, so v1 always displays USD whatever the user's account currency is. */
export const DISPLAY_CURRENCY = "USD";

export type MoneyOptions = {
  /** Keep up to 4 decimals (2 to 4). For profit and loss figures, where the small digits matter. */
  precise?: boolean;
};

/**
 * Currency string. Totals, balances and amounts show exactly 2 decimals ($85,786.86). Only a value under 1 in size (a per-unit price
 * such as $0.0123) keeps up to 4, and `precise` keeps up to 4 for P&L. Invalid currency codes fall back to USD.
 */
export function formatMoney(amount: number, currency: string = "USD", options: MoneyOptions = {}): string {
  const small = amount !== 0 && Math.abs(amount) < 1;
  const maximumFractionDigits = options.precise || small ? 4 : 2;
  const format = (code: string) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: 2, maximumFractionDigits }).format(amount);
  try {
    return format(currency);
  } catch {
    return format("USD");
  }
}
