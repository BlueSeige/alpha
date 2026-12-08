import { Notice } from "@/components/ui/notice";
import type { Subject } from "@/components/pages/notifications-view";
import { RestrictionBanner } from "@/components/shell/restriction-banner";
import { MyTrades } from "@/components/trade/my-trades";
import { TradeWorkspace } from "@/components/trade/trade-workspace";
import { getActiveRestrictions } from "@/lib/admin/restrictions";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { refreshQuotes } from "@/lib/markets/prices";
import type { AccountMode } from "@/lib/mode";
import { DEMO_BANNER } from "@/lib/trades/labels";
import { getTicketData, listMyTrades, listSwaps } from "@/lib/trades/queries";
import { settleUserLazily } from "@/lib/trades/settle";

type Props = { subject: Subject; mode: AccountMode; symbol?: string; /** "convert" opens the ticket on its Convert tab. */ side?: string; readOnly?: boolean; simulation?: boolean };

/**
 * The trade page for the subject. Read-only (an admin viewing a user) shows the history only: no chart, no ticket, no
 * Close now, and no settlement side effects. In simulation the workspace shows the built-in price display, never TradingView.
 */
export async function TradeView({ subject, mode, symbol, side, readOnly = false, simulation = false }: Props) {
  if (readOnly) {
    const [trades, swaps] = await Promise.all([listMyTrades(prisma, subject.userId, mode), listSwaps(prisma, subject.userId, mode)]);
    return (
      <section className="space-y-6" data-subject={subject.userId}>
        <RestrictionBanner userId={subject.userId} kind="TRADING_LOCKED" />
        <h1 className="text-xl font-semibold">Trades ({mode === "DEMO" ? "demo" : "real"} account)</h1>
        <div className="rounded-2xl bg-background p-5">
          <MyTrades open={trades.open} closed={trades.closed} swaps={swaps} live={null} readOnly />
        </div>
      </section>
    );
  }

  const feed = getFeed();
  await settleUserLazily(prisma, feed, subject.userId);
  try {
    // A no-op in simulation (the feed is the simulation feed).
    await refreshQuotes(prisma, feed);
  } catch (error) {
    console.error("[trade] price refresh failed", error);
  }
  const [ticket, trades, swaps, restrictions] = await Promise.all([
    getTicketData(prisma, subject.userId, mode),
    listMyTrades(prisma, subject.userId, mode),
    listSwaps(prisma, subject.userId, mode),
    getActiveRestrictions(prisma, subject.userId),
  ]);
  const lock = restrictions.find((r) => r.kind === "TRADING_LOCKED");
  const wanted = symbol?.trim().toUpperCase();
  const selected = ticket.instruments.find((i) => i.symbol === wanted) ?? ticket.instruments[0] ?? null;
  const unavailable = wanted && !ticket.instruments.some((i) => i.symbol === wanted) ? `${wanted} is not available to trade.` : null;

  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <h1 className="sr-only">Trade</h1>
      <RestrictionBanner userId={subject.userId} kind="TRADING_LOCKED" />
      {mode === "DEMO" && (
        <Notice tone="info" compact data-testid="demo-banner">{DEMO_BANNER}</Notice>
      )}
      {unavailable && <Notice tone="warning" compact>{unavailable}</Notice>}
      <TradeWorkspace
        ticket={ticket}
        initialSymbol={selected?.symbol ?? null}
        open={trades.open}
        closed={trades.closed}
        swaps={swaps}
        lockedReason={lock ? `Trading is locked: ${lock.reason}` : null}
        simulation={simulation}
        initialSide={side === "convert" ? "CONVERT" : undefined}
      />
    </section>
  );
}
