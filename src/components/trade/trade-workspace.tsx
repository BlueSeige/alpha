"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { usePrices } from "@/components/markets/use-prices";
import { MyTrades } from "@/components/trade/my-trades";
import { SimulatedPrice } from "@/components/trade/simulated-price";
import { TradeTicket } from "@/components/trade/trade-ticket";
import { TradingViewChart } from "@/components/trade/tradingview-chart";
import { formatPercent, formatPrice, pnlTone } from "@/lib/trades/format";
import type { SwapRow, TicketData, TradeRow } from "@/lib/trades/queries";
import { cn } from "@/lib/utils";

type Props = {
  ticket: TicketData;
  initialSymbol: string | null;
  open: TradeRow[];
  closed: TradeRow[];
  swaps: SwapRow[];
  lockedReason: string | null;
  /** In simulation mode the built-in price display replaces the TradingView chart, so its script is never loaded. */
  simulation?: boolean;
  initialSide?: "BUY" | "SELL" | "CONVERT";
};

export function TradeWorkspace({ ticket, initialSymbol, open, closed, swaps, lockedReason, simulation = false, initialSide }: Props) {
  const live = usePrices();
  const router = useRouter();
  const [symbol, setSymbol] = useState(initialSymbol);
  const instrument = ticket.instruments.find((i) => i.symbol === symbol) ?? null;
  const quote = instrument ? live?.instruments[instrument.symbol] : undefined;
  const price = quote?.price ?? instrument?.price ?? null;
  const change = quote?.change24h ?? null;

  // When the server has settled a trade (expiry, take-profit, stop-loss, an admin), the poll's open list changes: reload the lists.
  const shownIds = open.map((trade) => trade.id).join(",");
  const liveIds = live ? live.openIds.join(",") : null;
  useEffect(() => {
    if (liveIds !== null && liveIds !== shownIds) router.refresh();
  }, [liveIds, shownIds, router]);

  function choose(next: string) {
    setSymbol(next);
    window.history.replaceState(null, "", `/trade?symbol=${encodeURIComponent(next)}`);
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-3 rounded-2xl bg-background p-3">
          {instrument && (
            <div className="flex flex-wrap items-baseline justify-between gap-3 px-2 pt-1" data-testid="instrument-header">
              <div>
                <h2 className="text-lg font-semibold">{instrument.symbol}</h2>
                <p className="text-sm text-muted-foreground">{instrument.name}</p>
              </div>
              <div className="text-right">
                <p className="text-xl font-semibold tabular-nums" data-testid="header-price">{formatPrice(price)}</p>
                <p className={cn("text-sm tabular-nums", pnlTone(change))}>{formatPercent(change)}</p>
              </div>
            </div>
          )}
          {!instrument ? (
            <p className="p-6 text-sm text-muted-foreground">No instrument can be traded right now.</p>
          ) : simulation ? (
            <SimulatedPrice symbol={instrument.symbol} name={instrument.name} price={price} change24h={change} />
          ) : (
            <TradingViewChart symbol={`BINANCE:${instrument.feedSymbol}`} />
          )}
        </div>
        <div className="rounded-2xl bg-background p-5">
          <TradeTicket ticket={ticket} symbol={symbol} onSymbol={choose} live={live?.instruments ?? null} lockedReason={lockedReason} initialSide={initialSide} />
        </div>
      </div>
      <div className="rounded-2xl bg-background p-5">
        <MyTrades open={open} closed={closed} swaps={swaps} live={live?.trades ?? null} />
      </div>
    </div>
  );
}
