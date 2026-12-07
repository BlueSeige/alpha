"use client";

import { useState } from "react";
import { usePrices } from "@/components/markets/use-prices";
import { TradeTicket } from "@/components/trade/trade-ticket";
import type { TicketData } from "@/lib/trades/queries";

/** The Buy, Sell and Convert ticket of the Trade page, on the dashboard. Trade settings and history stay on /trade. */
export function DashboardTicket({ ticket, lockedReason }: { ticket: TicketData; lockedReason: string | null }) {
  const live = usePrices();
  const [symbol, setSymbol] = useState<string | null>(ticket.instruments[0]?.symbol ?? null);
  return <TradeTicket ticket={ticket} symbol={symbol} onSymbol={setSymbol} live={live?.instruments ?? null} lockedReason={lockedReason} />;
}
