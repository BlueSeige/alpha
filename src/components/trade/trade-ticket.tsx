"use client";

import { useState } from "react";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { openTradeAction } from "@/actions/trades";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { ConvertForm } from "@/components/trade/convert-form";
import { Flash } from "@/components/ui/flash";
import { Notice } from "@/components/ui/notice";
import type { InstrumentCategory } from "@/generated/prisma/enums";
import { formatMoney } from "@/lib/money";
import { formatPrice } from "@/lib/trades/format";
import { CATEGORY_LABEL, DURATIONS, DURATION_LABEL, LEVERAGE, SHORT_DURATION, TICKET_CATEGORIES, type DurationSeconds } from "@/lib/trades/labels";
import type { LiveQuote, TicketData } from "@/lib/trades/queries";
import { cn } from "@/lib/utils";

type Side = "BUY" | "SELL" | "CONVERT";
type Props = { ticket: TicketData; symbol: string | null; onSymbol: (symbol: string) => void; live: Record<string, LiveQuote> | null; lockedReason: string | null; initialSide?: Side };

const AMOUNT = /^\d+(\.\d+)?$/;
/** Active pill colour per side: Buy green, Sell red, Convert blue. The submit button of the order form follows the same colour. */
const SIDE_ACTIVE: Record<Side, string> = { BUY: "bg-emerald-500 text-emerald-950", SELL: "bg-red-500 text-white", CONVERT: "bg-primary text-primary-foreground" };
const SUBMIT_CLASS: Record<"BUY" | "SELL", string> = { BUY: "bg-emerald-500 text-emerald-950 hover:bg-emerald-400", SELL: "bg-red-500 text-white hover:bg-red-400" };
const TABS: { id: Side; label: string }[] = [{ id: "BUY", label: "Buy" }, { id: "SELL", label: "Sell" }, { id: "CONVERT", label: "Convert" }];

export function TradeTicket({ ticket, symbol, onSymbol, live, lockedReason, initialSide = "BUY" }: Props) {
  const [side, setSide] = useState<Side>(initialSide);
  return (
    <div className="space-y-5" data-testid="trade-ticket">
      <div role="tablist" aria-label="Order" className="grid grid-cols-3 gap-1 rounded-xl bg-secondary p-1">
        {TABS.map((tab) => (
          <button key={tab.id} type="button" role="tab" aria-selected={side === tab.id} onClick={() => setSide(tab.id)}
            className={cn("rounded-lg py-2 text-sm font-medium transition-colors duration-150",
              side === tab.id ? SIDE_ACTIVE[tab.id] : "text-muted-foreground hover:text-foreground")}>
            {tab.label}
          </button>
        ))}
      </div>
      {lockedReason && <Notice tone="danger">{lockedReason}</Notice>}
      <div key={side === "CONVERT" ? "convert" : "order"} className="tab-in">
        {side === "CONVERT" ? (
          <ConvertForm assets={ticket.convertAssets} live={live} disabled={lockedReason !== null} />
        ) : (
          <OrderForm key={side} direction={side} ticket={ticket} symbol={symbol} onSymbol={onSymbol} live={live} disabled={lockedReason !== null} />
        )}
      </div>
    </div>
  );
}

type OrderProps = { direction: "BUY" | "SELL"; ticket: TicketData; symbol: string | null; onSymbol: (symbol: string) => void; live: Record<string, LiveQuote> | null; disabled: boolean };

/** "BTCUSD Buy, $100.00 at 25x", built from what was submitted. */
function orderSummary(data: FormData, message: string): string {
  const stake = Number(data.get("stake"));
  const reference = message.match(/TRD-[A-Z0-9]+/)?.[0];
  const summary = `${data.get("symbol")} ${data.get("directionLabel")}, ${formatMoney(Number.isFinite(stake) ? stake : 0)} at ${data.get("leverage")}x`;
  return reference ? `${summary} · ${reference}` : summary;
}

function OrderForm({ direction, ticket, symbol, onSymbol, live, disabled }: OrderProps) {
  const current = ticket.instruments.find((i) => i.symbol === symbol) ?? ticket.instruments[0];
  const [stake, setStake] = useState("");
  const [leverage, setLeverage] = useState<number>(LEVERAGE.default);
  const [useTargets, setUseTargets] = useState(false);
  const [duration, setDuration] = useState<DurationSeconds>(DURATIONS[0]);

  if (!current) return <p className="text-sm text-muted-foreground">No instrument can be traded right now.</p>;
  const quote = live?.[current.symbol];
  const price = quote?.price ?? current.price;
  const stale = quote ? quote.stale : current.stale;
  const stakeNumber = AMOUNT.test(stake.trim()) ? Number(stake) : 0;
  const priceNumber = price ? Number(price) : 0;
  const units = stakeNumber > 0 && priceNumber > 0 ? (stakeNumber * leverage) / priceNumber : 0;
  const word = direction === "BUY" ? "Buy" : "Sell";
  const categories = TICKET_CATEGORIES.filter((c) => ticket.instruments.some((i) => i.category === c));
  const choices = ticket.instruments.filter((i) => i.category === current.category);

  function chooseCategory(next: InstrumentCategory) {
    const first = ticket.instruments.find((i) => i.category === next);
    if (first) onSymbol(first.symbol);
  }

  return (
    <ActionForm
      action={openTradeAction}
      submitLabel={`${word} ${current.symbol}`}
      submitClassName={SUBMIT_CLASS[direction]}
      resetOnSuccess={false}
      disabled={disabled || stale || stakeNumber <= 0}
      testId="order-form"
      confirm={{ message: "Open a {directionLabel} trade on {symbol} of {stakeLabel} at {leverage}x, about {units} units. The most you can lose is {stakeLabel}." }}
      onSuccess={() => setStake("")}
      toast={{ title: "Trade opened", description: orderSummary, errorTitle: "Trade not opened" }}
      celebrate={{ title: "Trade opened", description: orderSummary }}
    >
      <input type="hidden" name="direction" value={direction} />
      <input type="hidden" name="directionLabel" value={word} />
      <input type="hidden" name="stakeLabel" value={formatMoney(stakeNumber)} />
      <input type="hidden" name="units" value={units > 0 ? units.toPrecision(6) : "0"} />
      <SelectField label="Trade type" value={current.category} onChange={(event) => chooseCategory(event.target.value as InstrumentCategory)}>
        {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
      </SelectField>
      <SelectField label="Instrument" name="symbol" value={current.symbol} onChange={(event) => onSymbol(event.target.value)}>
        {choices.map((i) => <option key={i.symbol} value={i.symbol}>{i.symbol} · {i.name}</option>)}
      </SelectField>
      <TextField label="Amount (USD)" name="stake" inputMode="decimal" autoComplete="off" value={stake} onChange={(event) => setStake(event.target.value)} />
      <p className="flex justify-between gap-3 text-xs text-muted-foreground">
        <span>Available: <HideableAmount><span data-testid="usd-available">{formatMoney(Number(ticket.usdAvailable))}</span></HideableAmount></span>
        <span>Price: <Flash value={price}><span data-testid="ticket-price">{formatPrice(price)}</span></Flash>{stale && " (waiting for a fresh price)"}</span>
      </p>
      <div className="space-y-1.5">
        <div className="flex justify-between text-sm">
          <label htmlFor="leverage">Leverage</label>
          <span data-testid="leverage-value" className="tabular-nums">{leverage}x</span>
        </div>
        <input id="leverage" name="leverage" type="range" min={LEVERAGE.min} max={LEVERAGE.max} step={1} value={leverage}
          onChange={(event) => setLeverage(Number(event.target.value))} className="w-full accent-primary" />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="useTargets" checked={useTargets} onChange={(event) => setUseTargets(event.target.checked)} />
        Use TP/SL
      </label>
      {useTargets && (
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Take profit" name="takeProfit" inputMode="decimal" autoComplete="off" />
          <TextField label="Stop loss" name="stopLoss" inputMode="decimal" autoComplete="off" />
        </div>
      )}
      <div className="space-y-1.5">
        <p className="text-sm" id="duration-label">Duration</p>
        <input type="hidden" name="durationSeconds" value={duration} />
        <div role="group" aria-labelledby="duration-label" className="flex flex-wrap gap-2" data-testid="duration-chips">
          {DURATIONS.map((d) => (
            <button key={d} type="button" aria-pressed={duration === d} aria-label={DURATION_LABEL[d]} onClick={() => setDuration(d)}
              className={cn("rounded-full px-3.5 py-1.5 text-sm font-medium", duration === d ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground")}>
              {SHORT_DURATION[d]}
            </button>
          ))}
        </div>
      </div>
      {units > 0 && (
        <p className="text-xs text-muted-foreground">About {units.toPrecision(6)} {current.symbol} of exposure. The most you can lose is {formatMoney(stakeNumber)}.</p>
      )}
    </ActionForm>
  );
}
