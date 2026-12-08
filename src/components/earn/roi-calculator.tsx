"use client";

import { Calculator } from "lucide-react";
import { useState } from "react";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { CAPTIONS } from "@/lib/earn/labels";

export type CalculatorPool = { id: string; name: string; symbol: string; roiPct: string; termDays: number | null };

/** Amount x ROI for a chosen pool. An estimate in the browser only: nothing is sent or saved. */
export function RoiCalculator({ pools }: { pools: CalculatorPool[] }) {
  const [poolId, setPoolId] = useState(pools[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const pool = pools.find((p) => p.id === poolId);
  const value = Number(amount);
  const valid = pool && amount.trim() !== "" && Number.isFinite(value) && value > 0;
  const gain = valid ? Math.floor(((value * Number(pool.roiPct)) / 100) * 1e8) / 1e8 : 0;
  const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 8 });

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="h-11 w-full gap-2 uppercase" disabled={pools.length === 0}>
          <Calculator className="size-4" /> Calculate ROI
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Calculate ROI</DialogTitle>
        <DialogDescription>Estimate the fixed return of a pool for an amount.</DialogDescription>
        <div className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="roi-pool">Pool</Label>
            <select id="roi-pool" value={poolId} onChange={(e) => setPoolId(e.target.value)} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none">
              {pools.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.symbol}) - {p.roiPct}% ROI</option>)}
            </select>
          </div>
          <TextField label="Amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} endAdornment={<span className="text-sm font-semibold">{pool?.symbol}</span>} className="pr-20" />
          <div className="rounded-lg bg-secondary p-4 text-sm" data-testid="roi-result" aria-live="polite">
            {valid ? (
              <>
                <p>Return: <span className="font-semibold text-emerald-400">{fmt(gain)} {pool.symbol}</span>{pool.termDays ? ` after ${pool.termDays} days` : ""}</p>
                <p className="mt-1 text-muted-foreground">Paid back in total: {fmt(value + gain)} {pool.symbol}</p>
              </>
            ) : (
              <p className="text-muted-foreground">Enter an amount to see the return.</p>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{CAPTIONS.rates}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
