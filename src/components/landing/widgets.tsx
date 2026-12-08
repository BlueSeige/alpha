// Small static look-alikes of the real app widgets, built for the homepage. All numbers are illustrative
// and simulated; nothing here reads from the database or a price feed.
import { Eye } from "lucide-react";
import { cn } from "@/lib/utils";

export type MarketRow = { symbol: string; name: string; price: string; change: string; up: boolean; spark: number[]; tint: string };

export const MIXED_ROWS: MarketRow[] = [
  { symbol: "BTC", name: "Bitcoin", price: "67,420.50", change: "+2.41%", up: true, spark: [5, 7, 6, 9, 8, 11, 10, 13], tint: "bg-amber-400/15 text-amber-300" },
  { symbol: "ETH", name: "Ethereum", price: "3,512.18", change: "+1.12%", up: true, spark: [6, 5, 7, 8, 7, 9, 9, 10], tint: "bg-indigo-400/15 text-indigo-300" },
  { symbol: "XAU", name: "Gold", price: "2,348.60", change: "+0.58%", up: true, spark: [4, 5, 5, 6, 7, 6, 8, 8], tint: "bg-yellow-400/15 text-yellow-300" },
  { symbol: "EUR/USD", name: "Euro", price: "1.0842", change: "-0.21%", up: false, spark: [9, 8, 9, 7, 7, 6, 6, 5], tint: "bg-sky-400/15 text-sky-300" },
  { symbol: "SOL", name: "Solana", price: "158.34", change: "-1.76%", up: false, spark: [10, 9, 10, 8, 7, 7, 6, 5], tint: "bg-violet-400/15 text-violet-300" },
  { symbol: "TRY/USD", name: "Turkish lira", price: "0.0309", change: "-0.14%", up: false, spark: [8, 8, 7, 7, 6, 6, 6, 5], tint: "bg-red-400/15 text-red-300" },
  { symbol: "DOGE", name: "Dogecoin", price: "0.1604", change: "+3.20%", up: true, spark: [3, 4, 4, 6, 7, 9, 10, 12], tint: "bg-orange-400/15 text-orange-300" },
];

export const FOREX_ROWS: MarketRow[] = [
  { symbol: "EUR/USD", name: "Euro", price: "1.0842", change: "-0.21%", up: false, spark: [9, 8, 9, 7, 7, 6, 6, 5], tint: "bg-sky-400/15 text-sky-300" },
  { symbol: "TRY/USD", name: "Turkish lira", price: "0.0309", change: "-0.14%", up: false, spark: [8, 8, 7, 7, 6, 6, 6, 5], tint: "bg-red-400/15 text-red-300" },
  { symbol: "BRL/USD", name: "Brazilian real", price: "0.1912", change: "+0.33%", up: true, spark: [5, 5, 6, 6, 7, 8, 8, 9], tint: "bg-emerald-400/15 text-emerald-300" },
  { symbol: "ZAR/USD", name: "South African rand", price: "0.0541", change: "+0.09%", up: true, spark: [6, 6, 5, 7, 7, 7, 8, 8], tint: "bg-teal-400/15 text-teal-300" },
  { symbol: "XAU", name: "Gold", price: "2,348.60", change: "+0.58%", up: true, spark: [4, 5, 5, 6, 7, 6, 8, 8], tint: "bg-yellow-400/15 text-yellow-300" },
];

function Spark({ points, up }: { points: number[]; up: boolean }) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const d = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${(i / (points.length - 1)) * 48} ${18 - ((p - min) / (max - min || 1)) * 16 - 1}`)
    .join(" ");
  return (
    <svg viewBox="0 0 48 18" className="h-4 w-12" aria-hidden>
      <path d={d} fill="none" stroke={up ? "#34d399" : "#f87171"} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Panel chrome shared by the preview widgets. */
export function Panel({ title, tag, children, className }: { title: string; tag?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-2xl border border-border bg-card/90 p-4 sm:p-5", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {tag && (
          <span className="rounded-full border border-dashed border-border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            {tag}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

export function MarketsTable({ rows = MIXED_ROWS, className }: { rows?: MarketRow[]; className?: string }) {
  return (
    <div className={cn("lp-fade-bottom", className)} role="presentation">
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-1 pb-2 text-[11px] uppercase tracking-wider text-muted-foreground sm:grid-cols-[1fr_auto_auto_auto]">
        <span>Market</span>
        <span className="hidden sm:block">7d</span>
        <span className="text-right">Price</span>
        <span className="w-16 text-right">24h</span>
      </div>
      <ul className="divide-y divide-border/60">
        {rows.map((r) => (
          <li
            key={r.symbol}
            className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-1 py-2.5 text-sm sm:grid-cols-[1fr_auto_auto_auto]"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold", r.tint)}>
                {r.symbol.slice(0, 3)}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium leading-tight">{r.symbol}</span>
                <span className="block truncate text-xs text-muted-foreground">{r.name}</span>
              </span>
            </span>
            <span className="hidden sm:block">
              <Spark points={r.spark} up={r.up} />
            </span>
            <span className="text-right tabular-nums">{r.price}</span>
            <span className={cn("w-16 text-right tabular-nums", r.up ? "text-emerald-400" : "text-red-400")}>{r.change}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SignalMeter({ strength = 7, className }: { strength?: number; className?: string }) {
  const label = strength >= 8 ? "Strong" : strength >= 5 ? "Moderate" : "Weak";
  return (
    <div className={className}>
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs text-muted-foreground">Signal strength</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">
            {strength}
            <span className="text-base text-muted-foreground">/10</span>
          </p>
        </div>
        <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs font-medium text-emerald-300">{label} buy</span>
      </div>
      <div className="mt-4 flex gap-1.5" role="img" aria-label={`Signal strength ${strength} out of 10`}>
        {Array.from({ length: 10 }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-9 flex-1 rounded-[3px]",
              i < strength ? (i < 3 ? "bg-red-400/80" : i < 6 ? "bg-amber-300/80" : "bg-emerald-400/90") : "bg-secondary",
              i === strength - 1 && "lp-seg-live",
            )}
          />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
        <span>Sell</span>
        <span>Neutral</span>
        <span>Buy</span>
      </div>
    </div>
  );
}

const ALLOCATION = [
  { label: "Cash", pct: 46, color: "bg-primary" },
  { label: "Open trades", pct: 24, color: "bg-sky-300" },
  { label: "Staked", pct: 18, color: "bg-indigo-400" },
  { label: "Cold storage", pct: 12, color: "bg-slate-400" },
];

export function PortfolioCard({ className }: { className?: string }) {
  return (
    <div className={className}>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs text-muted-foreground">Total balance</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">$12,480.00</p>
          <p className="mt-1 text-xs tabular-nums text-emerald-400">+$184.20 today (example)</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-2.5 py-1 text-[11px] font-medium">
          <span className="lp-pulse size-1.5 rounded-full bg-emerald-400" />
          DEMO
        </span>
      </div>
      <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-secondary" role="img" aria-label="Allocation breakdown">
        {ALLOCATION.map((a) => (
          <span key={a.label} className={a.color} style={{ width: `${a.pct}%` }} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {ALLOCATION.map((a) => (
          <li key={a.label} className="flex items-center gap-2 text-muted-foreground">
            <span className={cn("size-2 rounded-full", a.color)} />
            <span className="truncate">{a.label}</span>
            <span className="ml-auto tabular-nums text-foreground">{a.pct}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WatchlistHint() {
  return (
    <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
      <Eye className="size-3" aria-hidden /> Illustrative numbers from a simulated account.
    </p>
  );
}
