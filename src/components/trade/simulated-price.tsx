import { formatPercent, formatPrice, pnlTone } from "@/lib/trades/format";
import { SIMULATED_PRICE_CAPTION } from "@/lib/simulation-labels";
import { cn } from "@/lib/utils";

type Props = { symbol: string; name: string; price: string | null; change24h: string | null };

/** The built-in price display used in simulation mode instead of the TradingView chart (which would call out to the network). */
export function SimulatedPrice({ symbol, name, price, change24h }: Props) {
  const change = change24h ?? "0";
  return (
    <div className="flex h-[220px] flex-col sm:h-[420px] items-center justify-center gap-2 rounded-xl bg-background p-6 text-center" data-testid="simulated-price" data-symbol={symbol}>
      <p className="text-sm text-muted-foreground">{symbol} · {name}</p>
      <p className="text-4xl font-semibold sm:text-5xl tabular-nums" data-testid="simulated-price-value">{formatPrice(price)}</p>
      <p className={cn("text-lg tabular-nums", pnlTone(change))}>{formatPercent(change)}</p>
      <p className="text-xs text-muted-foreground">{SIMULATED_PRICE_CAPTION}</p>
    </div>
  );
}
