import type { Metadata } from "next";
import { AutoRefresh } from "@/components/manage/auto-refresh";
import { TradeQueue } from "@/components/manage/trade-queue";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { requireAdmin } from "@/lib/session";
import { listTradeQueue, refreshForQueue } from "@/lib/trades/admin";
import { settleDue } from "@/lib/trades/settle";

export const metadata: Metadata = { title: "Trades" };

export default async function TradesPage() {
  const admin = await requireAdmin();
  const feed = getFeed();
  await refreshForQueue(prisma, feed);
  try {
    await settleDue(prisma, feed, { limit: 50 });
  } catch (error) {
    console.error("[manage] settlement before listing failed", error);
  }
  const { open, closed } = await listTradeQueue(prisma, admin.id);
  return (
    <section className="space-y-6">
      <AutoRefresh seconds={10} />
      <div>
        <h1 className="text-xl font-semibold">Trades</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every user&apos;s trades, open first. Add a profit to a running trade, or close any trade at the live price, at a price you enter, or with a result you enter; the user is notified.
        </p>
      </div>
      <TradeQueue open={open} closed={closed} />
    </section>
  );
}
