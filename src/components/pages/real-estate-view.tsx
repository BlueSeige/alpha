import Link from "next/link";
import { EarnTabs } from "@/components/earn/earn-tabs";
import { PositionsTable } from "@/components/earn/positions-table";
import { ProjectCard } from "@/components/earn/project-card";
import { BalanceVisibilityToggle, HideableAmount } from "@/components/dashboard/balance-visibility";
import { formatUsd } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { CAPTIONS, EARN_NO_EXIT, HOW_IT_WORKS, PLATFORM_PRODUCT_DEMO_ONLY, unitsLeft } from "@/lib/earn/labels";
import { earnSummary, listMyPositions, listProducts } from "@/lib/earn/queries";
import { platformProductAllowed } from "@/lib/earn/rules";
import type { AccountMode } from "@/lib/mode";

const TABS = [
  { id: "open", label: "Open" },
  { id: "closed", label: "Closed" },
  { id: "investments", label: "Your investments" },
  { id: "how", label: "How it works" },
] as const;

type Props = { userId: string; mode: AccountMode; isAdmin: boolean } & (
  | { variant: "page"; tab: string | undefined }
  | { variant: "embedded" }
);

/**
 * Real-estate projects. The page has the tabs Open, Closed (switched off or sold out), Your investments and How it works. The
 * Investing page embeds the same projects: the open list, then the user's investments.
 */
export async function RealEstateView(props: Props) {
  const { userId, mode, isAdmin } = props;
  const [products, summary, positions] = await Promise.all([
    listProducts(prisma, "REAL_ESTATE", { includeDisabled: true }),
    earnSummary(prisma, userId, mode, "REAL_ESTATE"),
    listMyPositions(prisma, userId, mode, "REAL_ESTATE"),
  ]);
  const allowed = platformProductAllowed(mode);
  const open = products.filter((p) => p.enabled && unitsLeft(p.totalUnits, p.unitsSold) !== 0);
  const closed = products.filter((p) => !p.enabled || unitsLeft(p.totalUnits, p.unitsSold) === 0);
  const embedded = props.variant === "embedded";
  const tab = embedded ? "open" : (TABS.find((t) => t.id === props.tab)?.id ?? "open");

  const projectGrid = (list: typeof products, isClosed: boolean) => (
    <div className="grid gap-4 md:grid-cols-2" data-testid={isClosed ? "closed-projects" : "open-projects"}>
      {list.map((product) => <ProjectCard key={product.id} product={product} isAdmin={isAdmin} disabled={!allowed} closed={isClosed} />)}
      {list.length === 0 && (
        <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground md:col-span-2">
          {isClosed ? "No closed projects." : "No projects are open right now."}
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {!allowed && (
        <p role="status" data-testid="demo-only-notice" className="rounded-xl border border-border bg-card p-4 text-sm">
          {PLATFORM_PRODUCT_DEMO_ONLY}. Switch to your demo account to try real estate.
        </p>
      )}
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">Total portfolio value <BalanceVisibilityToggle /></p>
          <p className="mt-1 text-3xl font-semibold" data-testid="re-portfolio"><HideableAmount>{formatUsd(summary.activeUsd)}</HideableAmount></p>
        </div>
        <Link href="/withdraw" className="rounded-xl bg-secondary px-5 py-2.5 text-sm font-medium hover:bg-secondary/70">Withdraw</Link>
      </section>

      {!embedded && <EarnTabs base="/earn/real-estate" tabs={TABS} active={tab} label="Real estate sections" />}

      {(embedded || tab === "open") && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Open projects</h2>
            {isAdmin && <Link href="/manage/earn?kind=REAL_ESTATE" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/80">+ Add project</Link>}
          </div>
          {projectGrid(open, false)}
          <p className="text-xs text-muted-foreground">{CAPTIONS.rates}</p>
        </section>
      )}

      {!embedded && tab === "closed" && (
        <section className="space-y-4">
          <h2 className="font-semibold">Closed projects</h2>
          {projectGrid(closed, true)}
        </section>
      )}

      {(embedded || tab === "investments") && (
        <section className="space-y-4">
          {embedded && <h2 className="font-semibold">Your investments</h2>}
          <PositionsTable positions={positions} noun="Project" empty="No investments yet." />
        </section>
      )}

      {!embedded && tab === "how" && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          {HOW_IT_WORKS.REAL_ESTATE.map((line) => <p key={line}>{line}</p>)}
          <p>{EARN_NO_EXIT}</p>
        </div>
      )}
    </div>
  );
}
