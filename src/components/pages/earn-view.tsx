import Link from "next/link";
import { EarnHeaderStats } from "@/components/earn/earn-header-stats";
import { EarnTabs } from "@/components/earn/earn-tabs";
import { MiningPoolCard } from "@/components/earn/mining-pool-card";
import { PoolCard } from "@/components/earn/pool-card";
import { PositionsTable } from "@/components/earn/positions-table";
import { prisma } from "@/lib/db";
import { CAPTIONS, CYCLE_LABEL, EARN_KIND_INFO, EARN_NO_EXIT, HOW_IT_WORKS, PLATFORM_PRODUCT_DEMO_ONLY } from "@/lib/earn/labels";
import { listMyPositions, listProducts, earnSummary } from "@/lib/earn/queries";
import { platformProductAllowed } from "@/lib/earn/rules";
import type { AccountMode } from "@/lib/mode";

const TABS = [
  { id: "pools", label: "Pools" },
  { id: "history", label: "Your history" },
  { id: "how", label: "How it works" },
] as const;

type Props = { kind: "STAKE" | "MINING"; userId: string; mode: AccountMode; tab: string | undefined; isAdmin: boolean };

/** The Stake and Mining pages share one body: header figures, then the tabs Pools, Your history and How it works. */
export async function EarnView({ kind, userId, mode, tab: rawTab, isAdmin }: Props) {
  const info = EARN_KIND_INFO[kind];
  const tab = TABS.find((t) => t.id === rawTab)?.id ?? "pools";
  const [products, summary, positions] = await Promise.all([
    listProducts(prisma, kind),
    earnSummary(prisma, userId, mode, kind),
    listMyPositions(prisma, userId, mode, kind),
  ]);
  const allowed = platformProductAllowed(mode);
  const cycle = products[0] ? CYCLE_LABEL[products[0].cycle] : "Daily";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {!allowed && (
        <p role="status" data-testid="demo-only-notice" className="rounded-xl border border-border bg-card p-4 text-sm">
          {PLATFORM_PRODUCT_DEMO_ONLY}. Switch to your demo account to try {info.label.toLowerCase()}.
        </p>
      )}
      <EarnHeaderStats
        kind={kind}
        summary={summary}
        cycle={cycle}
        pools={products.map((p) => ({ id: p.id, name: p.name, symbol: p.assetSymbol, roiPct: p.roiPct, termDays: p.termDays }))}
      />
      <EarnTabs base={info.route} tabs={TABS} active={tab} label={`${info.label} sections`} />

      {tab === "pools" && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Pools</h2>
            {isAdmin && (
              <Link href={`/manage/earn?kind=${kind}`} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/80">+ Add pool</Link>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-2" data-testid="pools">
            {products.map((product) =>
              kind === "STAKE" ? (
                <PoolCard key={product.id} product={product} isAdmin={isAdmin} disabled={!allowed} />
              ) : (
                <MiningPoolCard key={product.id} product={product} isAdmin={isAdmin} disabled={!allowed} />
              ),
            )}
            {products.length === 0 && <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground md:col-span-2">No pools are open right now.</p>}
          </div>
          <p className="text-xs text-muted-foreground">{CAPTIONS.rates}</p>
        </section>
      )}

      {tab === "history" && <PositionsTable positions={positions} noun="Pool" empty={`No ${info.plural} yet.`} />}

      {tab === "how" && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          {HOW_IT_WORKS[kind].map((line) => <p key={line}>{line}</p>)}
          <p>{EARN_NO_EXIT}</p>
        </div>
      )}
    </div>
  );
}
