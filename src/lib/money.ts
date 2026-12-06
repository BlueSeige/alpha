/** Every ledger value is in USD, so v1 always displays USD whatever the user's account currency is. */
export const DISPLAY_CURRENCY = "USD";

/** Currency string with 2 to 4 fraction digits ($0.00, $49,996.6971). Invalid codes fall back to USD. */
export function formatMoney(amount: number, currency: string = "USD"): string {
  const format = (code: string) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(amount);
  try {
    return format(currency);
  } catch {
    return format("USD");
  }
}
