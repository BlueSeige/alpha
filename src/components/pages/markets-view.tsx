import { MarketsTable } from "@/components/markets/markets-table";
import type { Subject } from "@/components/pages/notifications-view";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { refreshQuotes } from "@/lib/markets/prices";
import { listMarkets } from "@/lib/trades/queries";

/** Live markets with tabs, search and the subject's watchlist. Prices then refresh by polling. */
export async function MarketsView({ subject, simulation = false }: { subject: Subject; simulation?: boolean }) {
  try {
    // In simulation getFeed() is the simulation feed and this is a no-op: nothing reaches the network.
    await refreshQuotes(prisma, getFeed());
  } catch (error) {
    console.error("[markets] price refresh failed", error);
  }
  const rows = await listMarkets(prisma, subject.userId);
  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <div>
        <h1 className="text-xl font-semibold">Markets</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {simulation
            ? "Simulated prices in USD, set by the administrator. Star an instrument to keep it at the top."
            : "Live prices in USD (USDT pairs are shown as USD). Star an instrument to keep it at the top."}
        </p>
      </div>
      <div className="rounded-2xl bg-background p-6">
        <MarketsTable rows={rows} simulation={simulation} />
      </div>
    </section>
  );
}
