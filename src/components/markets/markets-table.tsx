"use client";

import { SearchX, Search, Star } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toggleWatchAction } from "@/actions/trades";
import { notifyError } from "@/lib/toast";
import { usePrices } from "@/components/markets/use-prices";
import { EmptyState } from "@/components/ui/empty-state";
import { Flash } from "@/components/ui/flash";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import type { InstrumentCategory } from "@/generated/prisma/enums";
import { formatPercent, formatPrice, pnlTone } from "@/lib/trades/format";
import { CATEGORY_LABEL, FOREX_NOTE, MARKET_TABS, STOCK_NOTE } from "@/lib/trades/labels";
import type { MarketRow } from "@/lib/trades/queries";
import { cn } from "@/lib/utils";

const th = "px-4 py-3 font-medium";

function flip(set: Set<string>, symbol: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(symbol);
  else next.delete(symbol);
  return next;
}

/** `simulation` hides the Binance-pairs note: in simulation the prices are set by the administrator. */
export function MarketsTable({ rows, simulation = false }: { rows: MarketRow[]; simulation?: boolean }) {
  const live = usePrices();
  const [tab, setTab] = useState<InstrumentCategory>("CRYPTO");
  const [q, setQ] = useState("");
  const [stars, setStars] = useState(() => new Set(rows.filter((row) => row.starred).map((row) => row.symbol)));
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function toggle(symbol: string) {
    const was = stars.has(symbol);
    setStars((current) => flip(current, symbol, !was));
    setError(null);
    const fd = new FormData();
    fd.set("symbol", symbol);
    startTransition(async () => {
      const result = await toggleWatchAction(fd).catch(() => ({ ok: false as const, error: "Could not update your watchlist. Try again." }));
      if (!result.ok) {
        setStars((current) => flip(current, symbol, was));
        setError(result.error);
        notifyError("Watchlist not updated", result.error);
      }
    });
  }

  const needle = q.trim().toLowerCase();
  // Starred instruments first; otherwise the catalog order (Array.prototype.sort is stable).
  const shown = rows
    .filter((row) => row.category === tab && (!needle || row.symbol.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle)))
    .sort((a, b) => Number(stars.has(b.symbol)) - Number(stars.has(a.symbol)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Markets" className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-xl bg-secondary p-1">
          {MARKET_TABS.map((category) => (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={tab === category}
              onClick={() => setTab(category)}
              className={cn("shrink-0 rounded-lg px-3 py-2 text-sm font-medium sm:px-4", tab === category ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {CATEGORY_LABEL[category]}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search markets" aria-label="Search markets" className="h-11 w-56 bg-background pl-9" />
        </div>
      </div>
      {tab === "STOCK" && <p className="text-sm text-muted-foreground" data-testid="stock-note">{STOCK_NOTE}.</p>}
      {!simulation && (tab === "FOREX" || tab === "COMMODITY") && <p className="text-sm text-muted-foreground" data-testid="forex-note">{FOREX_NOTE}</p>}
      {error && <FormError>{error}</FormError>}
      <div key={tab} className="tab-in relative overflow-x-auto">
        <table className="stack-table market-rows w-full text-left text-sm" data-testid="markets-table">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className={th}>Name</th>
              <th className={`${th} text-right`}>Price (USD)</th>
              <th className={`${th} text-right`}>24h change</th>
              <th className={`${th} w-12`}><span className="sr-only">Watchlist</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const quote = row.category === "STOCK" ? undefined : live?.instruments[row.symbol];
              const price = quote?.price ?? row.price;
              const change = quote?.change24h ?? row.change24h;
              const stale = quote ? quote.stale : row.stale;
              const starred = stars.has(row.symbol);
              return (
                <tr key={row.symbol} className="row-in border-t border-border" data-testid={`market-${row.symbol}`}>
                  <td className="px-4 py-3">
                    {row.tradable ? (
                      <Link href={`/trade?symbol=${encodeURIComponent(row.symbol)}`} className="font-medium hover:text-primary">{row.symbol}</Link>
                    ) : (
                      <span className="font-medium">{row.symbol}</span>
                    )}
                    <span className="ml-2 text-muted-foreground">{row.name}</span>
                    {row.category === "STOCK" && <p className="text-xs text-muted-foreground">{STOCK_NOTE}</p>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <Flash value={price}>{formatPrice(price)}</Flash>
                    {stale && price !== null && <span className="ml-2 text-xs text-amber-400" title="The live feed is not answering; this is the last good price">stale</span>}
                  </td>
                  <td className={cn("px-4 py-3 text-right tabular-nums", pnlTone(change))}><Flash value={change}>{formatPercent(change)}</Flash></td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      aria-label={`Star ${row.symbol}`}
                      aria-pressed={starred}
                      onClick={() => toggle(row.symbol)}
                      className="rounded-md p-1 text-muted-foreground hover:text-foreground"
                    >
                      <Star className={cn("size-4", starred && "fill-amber-400 text-amber-400")} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && <EmptyState icon={SearchX} title="No markets match your search" description="Try a different name or symbol." />}
      </div>
    </div>
  );
}
