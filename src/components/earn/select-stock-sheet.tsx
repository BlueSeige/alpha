"use client";

import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useState } from "react";
import { buyStockAction } from "@/actions/investing";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { CAPTIONS } from "@/lib/earn/labels";

/** Plain serializable data, as returned by listStocks. */
export type SheetStock = { symbol: string; name: string; priceUsd: string; quantity: string };

const usd = (value: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(value));

/** "Buy stocks": a drawer with a search box and the stock list. Picking a stock asks for a USD amount. */
export function SelectStockSheet({ stocks, availableUsd }: { stocks: SheetStock[]; availableUsd: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const picked = stocks.find((stock) => stock.symbol === selected) ?? null;
  const needle = query.trim().toLowerCase();
  const shown = needle ? stocks.filter((stock) => stock.name.toLowerCase().includes(needle) || stock.symbol.toLowerCase().includes(needle)) : stocks;

  return (
    <Sheet open={open} onOpenChange={(next) => { setOpen(next); if (!next) { setSelected(null); setQuery(""); } }}>
      <SheetTrigger asChild><Button className="rounded-lg" data-testid="buy-stocks">Buy stocks</Button></SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {picked && (
              <button type="button" onClick={() => setSelected(null)} aria-label="Back to the stock list" className="rounded-md p-1 text-muted-foreground hover:text-foreground">
                <ChevronLeft className="size-4" />
              </button>
            )}
            {picked ? `Buy ${picked.name}` : "Select a stock"}
          </SheetTitle>
          <SheetDescription>{CAPTIONS.stocks}</SheetDescription>
        </SheetHeader>

        {picked ? (
          <div className="mx-4 space-y-4" data-testid="buy-stock-form">
            <dl className="divide-y divide-border text-sm">
              <div className="flex justify-between py-3"><dt className="text-muted-foreground">Price</dt><dd className="font-medium">{usd(picked.priceUsd)} / {picked.symbol}</dd></div>
              <div className="flex justify-between py-3"><dt className="text-muted-foreground">You hold</dt><dd className="font-medium">{picked.quantity} {picked.symbol}</dd></div>
              <div className="flex justify-between py-3"><dt className="text-muted-foreground">Available USD</dt><dd className="font-medium">{usd(availableUsd)}</dd></div>
            </dl>
            <ActionForm action={buyStockAction} submitLabel="Buy" resetOnSuccess={false} testId="buy-stock" confirm={{ message: "{usdAmount} USD will be taken from your available balance." }} toast={{ title: "Order filled" }} celebrate={{ title: "Order filled", description: (_data, message) => message }}>
              <input type="hidden" name="symbol" value={picked.symbol} />
              <TextField label="Amount" name="usdAmount" inputMode="decimal" autoComplete="off" placeholder="Minimum 1" endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" required />
            </ActionForm>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
            <label className="relative block">
              <span className="sr-only">Search for a stock</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search for a stock"
                className="h-11 w-full rounded-lg border border-input bg-background pr-3 pl-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </label>
            <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto" data-testid="stock-list">
              {shown.map((stock) => (
                <li key={stock.symbol}>
                  <button
                    type="button"
                    onClick={() => setSelected(stock.symbol)}
                    data-testid={`stock-option-${stock.symbol}`}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-transparent bg-secondary/40 px-3 py-3 text-left text-sm hover:border-primary/60"
                  >
                    <span className="min-w-0 truncate"><span className="font-medium">{stock.name}</span> <span className="text-muted-foreground">{stock.quantity} {stock.symbol}</span></span>
                    <span className="flex shrink-0 items-center gap-2 text-muted-foreground">{usd(stock.priceUsd)} <ChevronRight className="size-4" aria-hidden /></span>
                  </button>
                </li>
              ))}
              {shown.length === 0 && <li><EmptyState icon={SearchX} title="No stocks match your search" /></li>}
            </ul>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
