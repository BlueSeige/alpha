"use client";

import { ArrowDownUp } from "lucide-react";
import { useState } from "react";
import { convertAction } from "@/actions/trades";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/form-error";
import type { ConvertAsset, LiveQuote } from "@/lib/trades/queries";

const AMOUNT = /^\d+(\.\d+)?$/;

/** The estimate is a display hint from polled prices; the server converts at its own fresh prices and rounds down. */
export function ConvertForm({ assets, live, disabled }: { assets: ConvertAsset[]; live: Record<string, LiveQuote> | null; disabled: boolean }) {
  const [from, setFrom] = useState(() => assets.find((a) => a.symbol === "USD")?.symbol ?? assets[0]?.symbol ?? "");
  const [to, setTo] = useState(() => assets.find((a) => a.symbol === "BTC")?.symbol ?? assets.find((a) => a.symbol !== from)?.symbol ?? "");
  const [amount, setAmount] = useState("");

  const priceOf = (asset: ConvertAsset | undefined): number => {
    if (!asset) return 0;
    const raw = asset.quoteSymbol ? (live?.[asset.quoteSymbol]?.price ?? asset.priceUsd) : asset.priceUsd;
    return raw ? Number(raw) : 0;
  };
  const fromAsset = assets.find((a) => a.symbol === from);
  const toAsset = assets.find((a) => a.symbol === to);
  const units = AMOUNT.test(amount.trim()) ? Number(amount) : 0;
  const fromPrice = priceOf(fromAsset);
  const toPrice = priceOf(toAsset);
  const estimate = units > 0 && fromPrice > 0 && toPrice > 0 ? (units * fromPrice) / toPrice : 0;

  if (assets.length < 2) return <EmptyState icon={ArrowDownUp} title="Nothing to convert right now" description="Fund your account first, then come back to swap." />;
  return (
    <ActionForm action={convertAction} submitLabel="Convert" resetOnSuccess={false} disabled={disabled || units <= 0 || from === to} testId="convert-form" onSuccess={() => setAmount("")}
      toast={{ title: "Swap confirmed", errorTitle: "Swap failed" }}
      celebrate={{ title: "Swap confirmed", description: (data, message) => `${data.get("amount")} ${data.get("from")} to ${data.get("to")}. ${message}` }}
    >
      <SelectField label="From" name="from" value={from} onChange={(event) => setFrom(event.target.value)}>
        {assets.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol} · {a.name}</option>)}
      </SelectField>
      <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} />
      <p className="text-xs text-muted-foreground">Available: {fromAsset?.available ?? "0"} {from}</p>
      <div className="flex justify-center">
        <Button type="button" variant="secondary" size="icon" aria-label="Swap direction" onClick={() => { setFrom(to); setTo(from); setAmount(""); }}>
          <ArrowDownUp />
        </Button>
      </div>
      <SelectField label="To" name="to" value={to} onChange={(event) => setTo(event.target.value)}>
        {assets.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol} · {a.name}</option>)}
      </SelectField>
      <p className="rounded-lg bg-secondary/40 p-3 text-sm">
        You receive about <span className="tabular-nums" data-testid="convert-estimate">{estimate.toFixed(Math.min(toAsset?.scale ?? 8, 8))}</span> {to}
      </p>
      {from === to && <FieldError>Choose two different assets.</FieldError>}
    </ActionForm>
  );
}
