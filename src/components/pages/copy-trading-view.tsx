import { SearchX, Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import Link from "next/link";
import { Search } from "lucide-react";
import { CopyingList } from "@/components/earn/copying-list";
import { EarnTabs } from "@/components/earn/earn-tabs";
import { ExpertCard } from "@/components/earn/expert-card";
import { prisma } from "@/lib/db";
import { listCopyPositions, listResultsByExpert } from "@/lib/earn/copy";
import { CAPTIONS, COPY_NEEDS_PRIME, HOW_IT_WORKS, PLATFORM_PRODUCT_DEMO_ONLY } from "@/lib/earn/labels";
import { listProducts } from "@/lib/earn/queries";
import { platformProductAllowed } from "@/lib/earn/rules";
import type { AccountMode } from "@/lib/mode";

const TABS = [
  { id: "experts", label: "Top experts" },
  { id: "copying", label: "Copying" },
  { id: "how", label: "How it works" },
] as const;

type Props = { userId: string; mode: AccountMode; isAdmin: boolean; isPrime: boolean; tab: string | undefined; query: string | undefined };

/** Copy trading: the tabs Top experts (with search), Copying and How it works. All the statistics are entered by the platform. */
export async function CopyTradingView({ userId, mode, isAdmin, isPrime, tab: rawTab, query }: Props) {
  const tab = TABS.find((t) => t.id === rawTab)?.id ?? "experts";
  const allowed = platformProductAllowed(mode);
  const blocked = !allowed ? PLATFORM_PRODUCT_DEMO_ONLY : !isPrime ? COPY_NEEDS_PRIME : null;
  const needle = (query ?? "").trim().toLowerCase();

  const [products, copies] = await Promise.all([listProducts(prisma, "COPY"), listCopyPositions(prisma, userId, mode)]);
  const experts = needle ? products.filter((p) => p.name.toLowerCase().includes(needle) || (p.profile?.handle ?? "").toLowerCase().includes(needle)) : products;
  const results = tab === "experts" ? await listResultsByExpert(prisma, experts.map((p) => p.id)) : new Map();
  const running = new Map(copies.filter((c) => c.running).map((c) => [c.productId, c]));

  return (
    <div className="space-y-6">
      {blocked && (
        <p role="status" data-testid="copy-blocked-notice" className="rounded-xl border border-border bg-card p-4 text-sm">
          {blocked}
          {allowed && !isPrime && <> <Link href="/services/subscribe" className="font-medium text-primary hover:underline">See the plans</Link>.</>}
        </p>
      )}
      <EarnTabs base="/earn/copy-trading" tabs={TABS} active={tab} label="Copy trading sections" />

      {tab === "experts" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">Top experts</h2>
            <div className="flex items-center gap-3">
              <form action="/earn/copy-trading" method="get" role="search" className="relative">
                <label>
                  <span className="sr-only">Search for experts</span>
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <input
                    type="search"
                    name="q"
                    defaultValue={query ?? ""}
                    placeholder="Search for experts"
                    className="h-11 w-64 rounded-lg border border-input bg-card pr-3 pl-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                </label>
              </form>
              {isAdmin && <Link href="/manage/earn?kind=COPY" className="rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/80">+ Add expert</Link>}
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2" data-testid="experts">
            {experts.map((product) => {
              const mine = running.get(product.id);
              return (
                <ExpertCard
                  key={product.id}
                  product={product}
                  isAdmin={isAdmin}
                  blocked={blocked}
                  copying={mine?.running ? { positionId: mine.id, payout: mine.running.payout, result: mine.running.result } : undefined}
                  results={(results.get(product.id) ?? []).map((r: { id: string; percent: string; reason: string; createdAt: Date }) => ({ ...r, createdAt: r.createdAt.toISOString() }))}
                />
              );
            })}
            {experts.length === 0 && <EmptyState icon={needle ? SearchX : Users} title={needle ? "No experts match your search" : "No experts are available right now"} className="rounded-2xl border border-border bg-card md:col-span-2" />}
          </div>
          <p className="text-xs text-muted-foreground">{CAPTIONS.statistics}</p>
        </section>
      )}

      {tab === "copying" && <CopyingList rows={copies} />}

      {tab === "how" && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          {HOW_IT_WORKS.COPY.map((line) => <p key={line}>{line}</p>)}
        </div>
      )}
    </div>
  );
}
