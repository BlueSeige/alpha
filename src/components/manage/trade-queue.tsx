import { DirectionPill, StatusPill } from "@/components/ui/status-pill";
import { Inbox } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import Link from "next/link";
import { addTradeProfitAction, closeTradeAtLiveAction, closeTradeAtPriceAction, closeTradeWithResultAction } from "@/actions/admin/trades";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { Countdown } from "@/components/trade/countdown";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/admin/format";
import { formatMoney } from "@/lib/money";
import type { QueueTrade } from "@/lib/trades/admin";
import { formatPrice, formatSignedUsd, pnlTone } from "@/lib/trades/format";
import { CLOSE_REASON_LABEL, DIRECTION_LABEL, SHORT_DURATION, type DurationSeconds } from "@/lib/trades/labels";
import { cn } from "@/lib/utils";

function Actions({ row }: { row: QueueTrade }) {
  const id = <input type="hidden" name="tradeId" value={row.id} />;
  return (
    <div className="flex w-48 flex-col gap-2">
      <ActionDialog
        trigger="Add profit"
        title="Add a profit to this trade"
        description={`Adds the profit you enter to ${row.reference} while it keeps running. Whatever closes it later — its timer or any close here — pays this profit on top of its own result.`}
        action={addTradeProfitAction}
        submitLabel="Add profit"
        resetOnSuccess={false}
      >
        {id}
        <TextField label="Profit (USD)" name="amount" inputMode="decimal" autoComplete="off" required />
        <TextareaField label="Reason" name="reason" required maxLength={500} />
      </ActionDialog>
      <ActionDialog
        trigger="Close at live price"
        title="Close at the live price"
        description={`Closes ${row.reference} at the current market price. The user is credited the stake plus the result and is notified.`}
        action={closeTradeAtLiveAction}
        submitLabel="Close trade"
        resetOnSuccess={false}
      >
        {id}
      </ActionDialog>
      <ActionDialog
        trigger="Close at price"
        triggerVariant="outline"
        title="Close at a price you enter"
        description={`Closes ${row.reference} at the price you enter. The user is credited the stake plus the result and is notified.`}
        action={closeTradeAtPriceAction}
        submitLabel="Close at price"
        resetOnSuccess={false}
      >
        {id}
        <TextField label="Price" name="price" inputMode="decimal" autoComplete="off" required endAdornment={<span className="text-sm font-semibold">USD</span>} className="pr-16" />
        <TextareaField label="Reason" name="reason" required maxLength={500} />
      </ActionDialog>
      <ActionDialog
        trigger="Close with result"
        triggerVariant="outline"
        title="Close with a result you enter"
        description={`Enter the profit, or a loss as a negative amount (at most the stake of ${row.stake} USD). The user is credited the stake plus the result and is notified.`}
        action={closeTradeWithResultAction}
        submitLabel="Close with result"
        resetOnSuccess={false}
      >
        {id}
        <TextField label="Result (USD)" name="pnl" inputMode="decimal" autoComplete="off" required />
        <TextareaField label="Reason" name="reason" required maxLength={500} />
      </ActionDialog>
    </div>
  );
}

function Row({ row }: { row: QueueTrade }) {
  const open = row.status === "OPEN";
  return (
    <li data-testid={`trade-row-${row.id}`} className="row-in rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">
            {row.reference} <Badge variant={row.mode === "REAL" ? "default" : "secondary"} className="ml-1">{row.mode === "REAL" ? "Real" : "Demo"}</Badge> <StatusPill status={row.status} className="ml-1" />
          </p>
          <p className="text-sm">
            <Link href={`/manage/users/${row.userId}`} className="text-primary hover:underline">{row.userName}</Link>{" "}
            <span className="text-muted-foreground">{row.userEmail}</span>
          </p>
          <p className="text-sm tabular-nums">
            <DirectionPill direction={row.direction} label={DIRECTION_LABEL[row.direction]} />{" "}
            {row.symbol} · {formatMoney(Number(row.stake))} at {row.leverage}x · {SHORT_DURATION[row.durationSeconds as DurationSeconds] ?? `${row.durationSeconds}s`} · entry {formatPrice(row.entryPrice)}
          </p>
          {open ? (
            <p className="text-sm">
              Live P&amp;L <span className={cn("tabular-nums", pnlTone(row.livePnl))}>{formatSignedUsd(row.livePnl)}</span> · time left <Countdown until={row.expiresAt} />
            </p>
          ) : (
            <p className="text-sm">
              {row.closeReason ? CLOSE_REASON_LABEL[row.closeReason] : ""} · exit {formatPrice(row.exitPrice)} ·{" "}
              <span className={cn("tabular-nums", pnlTone(row.pnl))}>{formatSignedUsd(row.pnl)}</span>
            </p>
          )}
          <p className="text-xs text-muted-foreground">Opened {formatDateTime(row.openedAt)}{row.closedAt ? ` · closed ${formatDateTime(row.closedAt)}` : ""}</p>
        </div>
        {open && <Actions row={row} />}
      </div>
    </li>
  );
}

export function TradeQueue({ open, closed }: { open: QueueTrade[]; closed: QueueTrade[] }) {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-medium">Open trades ({open.length})</h2>
        <ul className="mt-3 space-y-3" data-testid="trades-open">
          {open.map((row) => <Row key={row.id} row={row} />)}
          {open.length === 0 && <li className="rounded-xl border border-border"><EmptyState icon={Inbox} title="No open trades." /></li>}
        </ul>
      </div>
      <div>
        <h2 className="font-medium">Recently closed</h2>
        <ul className="mt-3 space-y-3" data-testid="trades-closed">
          {closed.map((row) => <Row key={row.id} row={row} />)}
          {closed.length === 0 && <li className="rounded-xl border border-border"><EmptyState icon={Inbox} title="No closed trades yet." /></li>}
        </ul>
      </div>
    </div>
  );
}
