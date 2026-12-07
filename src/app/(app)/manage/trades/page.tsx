import type { Metadata } from "next";
import { AutoRefresh } from "@/components/manage/auto-refresh";
import { TradeQueue } from "@/components/manage/trade-queue";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { requireAdmin } from "@/lib/session";
import { isSimulation } from "@/lib/simulation";
import { listTradeQueue, refreshForQueue } from "@/lib/trades/admin";
import { settleDue } from "@/lib/trades/settle";

export const metadata: Metadata = { title: "Trades" };

export default async function TradesPage() {
  const admin = await requireAdmin();
  const simulation = isSimulation();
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
          {simulation
            ? "Every user's trades, open first. Simulation mode: close any trade at the current price or at a price you enter, or close it with a result you enter. The user sees it marked as simulated."
            : "Every user's trades, open first. Close any trade at the live price. On demo accounts only, you may close a trade with a result you enter; the user sees it marked as simulated."}
        </p>
      </div>
      <TradeQueue open={open} closed={closed} simulation={simulation} />
    </section>
  );
}
