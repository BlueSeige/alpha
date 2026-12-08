"use client";

import { Eye, EyeOff } from "lucide-react";
import { AMOUNT_MASK, useHideBalance } from "@/components/dashboard/balance-visibility";
import { formatMoney } from "@/lib/money";

export function AssetsOverview({ totalUsd, cryptoPct, fiatPct }: { totalUsd: string; cryptoPct: number; fiatPct: number }) {
  const [hidden, toggle] = useHideBalance();
  const empty = cryptoPct + fiatPct === 0;
  return (
    <div>
      <div className="flex items-center gap-2 text-muted-foreground">
        <span className="text-sm font-medium">Total Balance</span>
        <button type="button" onClick={toggle} aria-label={hidden ? "Show balance" : "Hide balance"} className="rounded-md p-1 hover:text-foreground">
          {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <p className="mt-1 text-3xl font-semibold tabular-nums" data-testid="assets-total">{hidden ? "$" + AMOUNT_MASK : formatMoney(Number(totalUsd))}</p>
      <div className="mt-8 flex h-7 gap-1 overflow-hidden rounded-lg bg-secondary" role="img" aria-label={`Crypto ${cryptoPct}%, fiat ${fiatPct}%`}>
        {!empty && <div className="rounded-l-lg bg-primary" style={{ width: `${cryptoPct}%` }} />}
        {!empty && <div className="rounded-r-lg bg-indigo-500" style={{ width: `${fiatPct}%` }} />}
      </div>
      <div className="mt-4 flex gap-12 text-sm">
        <div><p className="flex items-center gap-2 text-muted-foreground"><span className="size-2 rounded-full bg-primary" />Crypto</p><p className="mt-1 font-semibold" data-testid="crypto-pct">{cryptoPct}%</p></div>
        <div><p className="flex items-center gap-2 text-muted-foreground"><span className="size-2 rounded-full bg-indigo-500" />Fiat</p><p className="mt-1 font-semibold" data-testid="fiat-pct">{fiatPct}%</p></div>
      </div>
    </div>
  );
}
