"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

const DURATIONS = ["2m", "10m", "30m", "1h", "1d"] as const;
const TICKS = [1, 25, 50, 75, 100];

/** A look-alike of the real trade ticket for the homepage. It is interactive but submits nothing. */
export function TradeTicketMock({ className }: { className?: string }) {
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [leverage, setLeverage] = useState(20);
  const [duration, setDuration] = useState<(typeof DURATIONS)[number]>("10m");
  const [useTargets, setUseTargets] = useState(false);
  const stake = 250;
  const fill = ((leverage - 1) / 99) * 100;

  return (
    <div className={cn("space-y-4", className)}>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1" role="group" aria-label="Direction">
        {(["BUY", "SELL"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={side === s}
            onClick={() => setSide(s)}
            className={cn(
              "h-9 rounded-lg text-sm font-semibold transition-colors active:translate-y-px",
              side === s
                ? s === "BUY"
                  ? "bg-emerald-500 text-emerald-950"
                  : "bg-red-500 text-red-950"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {s === "BUY" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>

      <div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Leverage</span>
          <output
            htmlFor="lp-leverage"
            className="rounded-md bg-primary/15 px-2 py-0.5 text-sm font-semibold tabular-nums text-primary"
          >
            {leverage}x
          </output>
        </div>
        <input
          id="lp-leverage"
          type="range"
          min={1}
          max={100}
          step={1}
          value={leverage}
          aria-label="Leverage"
          onChange={(e) => setLeverage(Number(e.target.value))}
          className="lp-range mt-2"
          style={{ ["--fill" as string]: `${fill}%` }}
        />
        <div className="flex justify-between px-0.5 text-[10px] tabular-nums text-muted-foreground" aria-hidden>
          {TICKS.map((t) => (
            <span key={t}>{t}x</span>
          ))}
        </div>
      </div>

      <div>
        <p className="text-xs text-muted-foreground">Duration</p>
        <div className="mt-2 flex gap-1.5" role="group" aria-label="Duration">
          {DURATIONS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={duration === d}
              onClick={() => setDuration(d)}
              className={cn(
                "h-8 flex-1 rounded-lg border text-xs font-medium transition-colors active:translate-y-px",
                duration === d
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-secondary/60 text-muted-foreground hover:text-foreground",
              )}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" checked={useTargets} onChange={(e) => setUseTargets(e.target.checked)} className="accent-primary" />
        Use TP/SL
      </label>
      {useTargets && (
        <div className="grid grid-cols-2 gap-2 text-xs" aria-label="Take-profit and stop-loss">
          <div className="rounded-lg border border-border bg-secondary/60 px-3 py-2">
            <p className="text-muted-foreground">Take profit</p>
            <p className="mt-0.5 font-semibold tabular-nums text-emerald-400">{side === "BUY" ? "+5%" : "-5%"} price</p>
          </div>
          <div className="rounded-lg border border-border bg-secondary/60 px-3 py-2">
            <p className="text-muted-foreground">Stop loss</p>
            <p className="mt-0.5 font-semibold tabular-nums text-red-400">{side === "BUY" ? "-2%" : "+2%"} price</p>
          </div>
        </div>
      )}

      <dl className="space-y-1.5 rounded-xl border border-dashed border-border p-3 text-xs">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Stake</dt>
          <dd className="tabular-nums">${stake.toFixed(2)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Position size</dt>
          <dd className="tabular-nums">${(stake * leverage).toLocaleString("en-US")}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Most you can lose</dt>
          <dd className="tabular-nums">${stake.toFixed(2)}</dd>
        </div>
      </dl>

      <div
        aria-hidden
        className={cn(
          "flex h-10 w-full items-center justify-center rounded-xl text-sm font-semibold",
          side === "BUY" ? "bg-emerald-500/90 text-emerald-950" : "bg-red-500/90 text-red-950",
        )}
      >
        {side === "BUY" ? "Buy" : "Sell"} BTC for {duration}
      </div>
      <p className="text-center text-[11px] text-muted-foreground">Preview only. Create a demo account to place a practice trade.</p>
    </div>
  );
}
