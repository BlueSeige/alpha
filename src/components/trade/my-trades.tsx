"use client";

import { ArrowLeftRight, CandlestickChart, History } from "lucide-react";
import { useState } from "react";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { closeTradeAction } from "@/actions/trades";
import { ActionForm } from "@/components/manage/action-form";
import { Countdown } from "@/components/trade/countdown";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { DirectionPill, StatusPill } from "@/components/ui/status-pill";
import { formatDateTime } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";
import { formatPrice, formatSignedUsd, pnlTone } from "@/lib/trades/format";
import { CLOSE_REASON_LABEL, DIRECTION_LABEL, SHORT_DURATION, SIMULATED_LABEL, type DurationSeconds } from "@/lib/trades/labels";
import type { SwapRow, TradeRow } from "@/lib/trades/queries";
import { cn } from "@/lib/utils";

type Props = {
  open: TradeRow[];
  closed: TradeRow[];
  swaps: SwapRow[];
  /** Live P&L by trade id from the price poll; null in a read-only view or before the first poll. */
  live: Record<string, { pnl: string | null }> | null;
  readOnly?: boolean;
};

const th = "px-3 py-3 font-medium";
const td = "px-3 py-3";
const label = (row: TradeRow) => `${row.symbol} · ${row.leverage}x · ${SHORT_DURATION[row.durationSeconds as DurationSeconds] ?? `${row.durationSeconds}s`}`;

export function MyTrades({ open, closed, swaps, live, readOnly = false }: Props) {
  const [tab, setTab] = useState<"all" | "swaps">("all");
  return (
    <div className="space-y-5" data-testid="my-trades">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">My trades</h2>
        <div role="tablist" aria-label="History" className="flex gap-1 rounded-xl bg-secondary p-1">
          {(["all", "swaps"] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={cn("rounded-lg px-4 py-1.5 text-sm font-medium", tab === id ? "bg-background" : "text-muted-foreground")}>
              {id === "all" ? "All" : "Swaps"}
            </button>
          ))}
        </div>
      </div>

      {tab === "all" ? (
        <div className="tab-in space-y-5">
          <div>
            <h3 className="text-sm font-medium">Open ({open.length})</h3>
            <div className="mt-2 overflow-x-auto">
              <table className="stack-table w-full text-left text-sm" data-testid="open-trades">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className={th}>Date</th><th className={th}>Trade</th><th className={th}>Direction</th>
                    <th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Entry price</th>
                    <th className={`${th} text-right`}>Profit</th><th className={th}>Time left</th><th className={th}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {open.map((row) => {
                    const pnl = live?.[row.id]?.pnl ?? row.livePnl;
                    return (
                      <tr key={row.id} className="row-in border-t border-border" data-testid={`trade-${row.reference}`}>
                        <td data-label="Date" className={`${td} text-muted-foreground`}>{formatDateTime(row.openedAt)}</td>
                        <td data-label="Trade" className={td}>{label(row)} <StatusPill status="OPEN" className="ml-1" /></td>
                        <td data-label="Direction" className={td}><DirectionPill direction={row.direction} label={DIRECTION_LABEL[row.direction]} /></td>
                        <td data-label="Amount" className={`${td} text-right tabular-nums`}><HideableAmount>{formatMoney(Number(row.stake))}</HideableAmount></td>
                        <td data-label="Entry price" className={`${td} text-right tabular-nums`}>{formatPrice(row.entryPrice)}</td>
                        <td data-label="Profit" className={cn(td, "text-right tabular-nums", pnlTone(pnl))} data-testid={`pnl-${row.reference}`} data-pnl={pnl ?? ""}><HideableAmount>{formatSignedUsd(pnl)}</HideableAmount></td>
                        <td data-label="Time left" className={td}><Countdown until={row.expiresAt} /></td>
                        <td data-label="" className={td}>
                          {readOnly ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <ActionForm action={closeTradeAction} submitLabel="Close now" variant="secondary" resetOnSuccess={false} className="w-32 space-y-1" toast={{ title: "Trade closed" }}>
                              <input type="hidden" name="tradeId" value={row.id} />
                            </ActionForm>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {open.length === 0 && <EmptyState icon={CandlestickChart} title="No open trades" description="Trades you open show up here with live profit." />}
            </div>
          </div>
          <div>
            <h3 className="text-sm font-medium">Closed</h3>
            <div className="mt-2 overflow-x-auto">
              <table className="stack-table w-full text-left text-sm" data-testid="closed-trades">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className={th}>Date</th><th className={th}>Trade</th><th className={th}>Direction</th>
                    <th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Entry price</th>
                    <th className={`${th} text-right`}>Exit price</th><th className={`${th} text-right`}>Profit</th><th className={th}>Closed</th>
                  </tr>
                </thead>
                <tbody>
                  {closed.map((row) => (
                    <tr key={row.id} className="row-in border-t border-border" data-testid={`trade-${row.reference}`}>
                      <td data-label="Date" className={`${td} text-muted-foreground`}>{row.closedAt ? formatDateTime(row.closedAt) : ""}</td>
                      <td data-label="Trade" className={td}>{label(row)} <StatusPill status="CLOSED" className="ml-1" /></td>
                      <td data-label="Direction" className={td}><DirectionPill direction={row.direction} label={DIRECTION_LABEL[row.direction]} /></td>
                      <td data-label="Amount" className={`${td} text-right tabular-nums`}><HideableAmount>{formatMoney(Number(row.stake))}</HideableAmount></td>
                      <td data-label="Entry price" className={`${td} text-right tabular-nums`}>{formatPrice(row.entryPrice)}</td>
                      <td data-label="Exit price" className={`${td} text-right tabular-nums`}>{formatPrice(row.exitPrice)}</td>
                      <td data-label="Profit" className={cn(td, "text-right tabular-nums", pnlTone(row.pnl))} data-testid={`pnl-${row.reference}`} data-pnl={row.pnl ?? ""}>
                        <HideableAmount>{formatSignedUsd(row.pnl)}</HideableAmount>
                        {row.simulated && <Badge variant="secondary" className="ml-2" title={SIMULATED_LABEL}>Simulated</Badge>}
                        {row.simulated && <p className="text-xs text-muted-foreground">{SIMULATED_LABEL}</p>}
                      </td>
                      <td data-label="Closed" className={`${td} text-muted-foreground`}>{row.closeReason ? CLOSE_REASON_LABEL[row.closeReason] : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {closed.length === 0 && <EmptyState icon={History} title="No closed trades yet" description="Finished trades and their results are listed here." />}
            </div>
          </div>
        </div>
      ) : (
        <div className="tab-in overflow-x-auto">
          <table className="stack-table w-full text-left text-sm" data-testid="swaps-table">
            <thead className="text-xs text-muted-foreground">
              <tr><th className={th}>Date</th><th className={th}>From</th><th className={th}>To</th><th className={`${th} text-right`}>Rate</th></tr>
            </thead>
            <tbody>
              {swaps.map((row) => (
                <tr key={row.id} className="row-in border-t border-border" data-testid={`swap-${row.id}`}>
                  <td data-label="Date" className={`${td} text-muted-foreground`}>{formatDateTime(row.createdAt)}</td>
                  <td data-label="From" className={`${td} tabular-nums`}><HideableAmount>-{row.fromAmount} {row.from}</HideableAmount></td>
                  <td data-label="To" className={`${td} tabular-nums text-emerald-400`}><HideableAmount>+{row.toAmount} {row.to}</HideableAmount></td>
                  <td data-label="Rate" className={`${td} text-right text-muted-foreground`}>{row.from} {formatPrice(row.fromPriceUsd)} · {row.to} {formatPrice(row.toPriceUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {swaps.length === 0 && <EmptyState icon={ArrowLeftRight} title="No conversions yet" description="Use the Convert tab to swap one asset for another." />}
        </div>
      )}
    </div>
  );
}
