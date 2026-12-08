import { CandlestickChart, History } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Metadata } from "next";
import { loadMarketPricesAction, setInstrumentPriceAction, setStockPriceAction } from "@/actions/admin/prices";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { formatDateTime } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { formatPercent } from "@/lib/trades/format";
import { listInstrumentPrices, listPriceChanges, listStockPrices } from "@/lib/markets/admin-prices";
import { requireAdmin } from "@/lib/session";
import { isSimulation } from "@/lib/simulation";
import { PRICES_OFF_NOTE } from "@/lib/simulation-labels";
import { CATEGORY_LABEL } from "@/lib/trades/labels";

export const metadata: Metadata = { title: "Prices" };

export default async function PricesPage() {
  const admin = await requireAdmin();
  if (!isSimulation()) {
    return (
      <section className="space-y-2">
        <h1 className="text-xl font-semibold">Prices</h1>
        <p data-testid="prices-off-note" className="text-sm text-muted-foreground">{PRICES_OFF_NOTE}</p>
      </section>
    );
  }
  const [rows, changes, stocks] = await Promise.all([
    listInstrumentPrices(prisma, admin.id),
    listPriceChanges(prisma, admin.id, { take: 50 }),
    listStockPrices(prisma, admin.id),
  ]);
  return (
    <section className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Prices</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Simulation mode: users trade at the prices set here. Setting a price closes open trades whose take-profit or stop-loss it crosses.
          </p>
        </div>
        <div className="w-64">
          <ActionDialog
            trigger="Load current market prices"
            title="Load current market prices"
            description="Reads the live market feed once and sets every instrument it prices. Instruments it does not return keep their price."
            action={loadMarketPricesAction}
            submitLabel="Load prices"
            confirm={{ message: "Open trades whose take-profit or stop-loss the new prices cross will close now." }}
          >
            <TextareaField label="Reason" name="reason" required maxLength={500} />
          </ActionDialog>
        </div>
      </div>

      <div className="relative overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm" data-testid="price-table">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-3 font-medium">Symbol</th>
              <th className="p-3 font-medium">Name</th>
              <th className="p-3 font-medium">Category</th>
              <th className="p-3 text-right font-medium">Price (USD)</th>
              <th className="p-3 text-right font-medium">24h change</th>
              <th className="p-3 font-medium">Last changed</th>
              <th className="p-3 text-right font-medium">Open trades</th>
              <th className="p-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.symbol} data-testid={`price-row-${row.symbol}`} className="border-t border-border">
                <td className="p-3 font-medium">{row.symbol}</td>
                <td className="p-3">{row.name}</td>
                <td className="p-3">{CATEGORY_LABEL[row.category]}</td>
                <td className="p-3 text-right tabular-nums">{row.price ?? "Not set"}</td>
                <td className="p-3 text-right tabular-nums">{row.change24h === null ? "-" : formatPercent(row.change24h)}</td>
                <td className="p-3">{row.priceUpdatedAt ? formatDateTime(row.priceUpdatedAt) : "Never"}</td>
                <td className="p-3 text-right tabular-nums">{row.openTrades}</td>
                <td className="w-36 p-3">
                  <ActionDialog
                    trigger="Set price"
                    title={`Set the ${row.symbol} price`}
                    description="The new price applies to every trade and conversion on this instrument straight away."
                    action={setInstrumentPriceAction}
                    submitLabel="Set price"
                    resetOnSuccess={false}
                    confirm={{ message: "Open trades on this instrument whose take-profit or stop-loss this price crosses will close now." }}
                  >
                    <input type="hidden" name="symbol" value={row.symbol} />
                    <TextField label="Price" name="price" inputMode="decimal" autoComplete="off" defaultValue={row.price ?? ""} endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" required />
                    <TextareaField label="Reason" name="reason" required maxLength={500} />
                  </ActionDialog>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={8}><EmptyState icon={CandlestickChart} title="No instruments have a market price yet" /></td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div>
        <h2 className="font-medium">Stocks</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Indicative prices that users buy and sell stocks at under Investing. Setting one revalues every holding straight away. No trade is closed.
        </p>
        <div className="relative mt-3 max-h-96 overflow-auto rounded-xl border border-border">
          <table className="w-full text-sm" data-testid="stock-price-table">
            <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3 font-medium">Symbol</th>
                <th className="p-3 font-medium">Name</th>
                <th className="p-3 text-right font-medium">Price (USD)</th>
                <th className="p-3 font-medium">Last changed</th>
                <th className="p-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {stocks.map((stock) => (
                <tr key={stock.symbol} data-testid={`stock-price-row-${stock.symbol}`} className="border-t border-border">
                  <td className="p-3 font-medium">{stock.symbol}</td>
                  <td className="p-3">{stock.name}</td>
                  <td className="p-3 text-right tabular-nums">{stock.price}</td>
                  <td className="p-3">{formatDateTime(stock.priceUpdatedAt)}</td>
                  <td className="w-36 p-3">
                    <ActionDialog
                      trigger="Set price"
                      title={`Set the ${stock.symbol} price`}
                      description="The new price applies to every purchase and sale of this stock straight away."
                      action={setStockPriceAction}
                      submitLabel="Set price"
                      resetOnSuccess={false}
                    >
                      <input type="hidden" name="symbol" value={stock.symbol} />
                      <TextField label="Price" name="price" inputMode="decimal" autoComplete="off" defaultValue={stock.price} endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" required />
                      <TextareaField label="Reason" name="reason" required maxLength={500} />
                    </ActionDialog>
                  </td>
                </tr>
              ))}
              {stocks.length === 0 && <tr><td colSpan={5}><EmptyState icon={CandlestickChart} title="No stocks are listed" /></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h2 className="font-medium">Latest price changes</h2>
        <ul className="mt-3 space-y-2" data-testid="price-changes">
          {changes.map((change) => (
            <li key={change.id} className="rounded-xl border border-border bg-background p-3 text-sm">
              <p>
                <span className="font-medium">{change.symbol}</span>{" "}
                <span className="tabular-nums">{change.oldPrice ?? "none"} to {change.newPrice}</span>{" "}
                <span className="text-muted-foreground">({change.source === "LOAD" ? "loaded from market" : "set by hand"}, {change.actorName}, {formatDateTime(change.createdAt)})</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{change.reason}</p>
            </li>
          ))}
          {changes.length === 0 && <li className="rounded-xl border border-border"><EmptyState icon={History} title="No prices have been set yet" /></li>}
        </ul>
      </div>
    </section>
  );
}
