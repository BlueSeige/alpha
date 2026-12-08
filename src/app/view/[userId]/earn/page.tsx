import { StatusPill } from "@/components/ui/status-pill";
import Link from "next/link";
import { loadViewSubject } from "@/app/view/[userId]/load";
import { PositionsTable } from "@/components/earn/positions-table";
import { ensureTradingAccounts } from "@/lib/accounts";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { CARD_STATUS_LABEL, formatExpiry, maskCard } from "@/lib/cards/labels";
import { myCard } from "@/lib/cards";
import { prisma } from "@/lib/db";
import { EARN_KINDS, EARN_KIND_INFO } from "@/lib/earn/labels";
import { listMyPositions } from "@/lib/earn/queries";
import { oneOf } from "@/lib/admin/form";
import { listStocks } from "@/lib/investing/stocks";
import { loadSubscribeView } from "@/lib/plans/queries";
import { listMyPurchases } from "@/lib/signals/queries";
import { vaultHoldings } from "@/lib/vaults";
import { cn } from "@/lib/utils";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const empty = (text: string) => <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">{text}</p>;

/** Read-only: everything the user has in the Earn and Services areas. Nothing here writes (positions are shown as they stand, without settling). */
export default async function ViewEarn({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { subject } = await loadViewSubject((await params).userId);
  const mode = oneOf((await searchParams).mode, ["REAL", "DEMO"] as const) ?? "REAL";
  const accountId = (await ensureTradingAccounts(prisma, subject.id))[mode];
  const [positions, vault, card, plan, purchases, stocks] = await Promise.all([
    Promise.all(EARN_KINDS.map((kind) => listMyPositions(prisma, subject.id, mode, kind))),
    vaultHoldings(prisma, accountId),
    myCard(prisma, subject.id),
    loadSubscribeView(prisma, subject.id),
    listMyPurchases(prisma, subject.id, mode),
    listStocks(prisma, subject.id, mode),
  ]);
  const heldStocks = stocks.filter((s) => Number(s.quantity) > 0);

  return (
    <div className="space-y-8" data-testid="view-earn">
      <nav aria-label="Account" className="flex gap-2">
        {(["REAL", "DEMO"] as const).map((m) => (
          <Link key={m} href={`/view/${subject.id}/earn?mode=${m}`} aria-current={m === mode ? "page" : undefined}
            className={cn("rounded-lg px-3 py-2 text-sm", m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground")}>
            {m === "REAL" ? "Real" : "Demo"}
          </Link>
        ))}
      </nav>

      <Section title="Plan and card">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-4 text-sm" data-testid="view-plan">
            <p className="text-xs text-muted-foreground">Plan</p>
            <p className="mt-1 font-semibold">{plan.current === "PRIME" ? "Prime" : "Starter"}</p>
            <p className="text-muted-foreground">{plan.expiresAt ? `Until ${formatDateTime(plan.expiresAt)}` : plan.current === "PRIME" ? "No end date" : "Free tier"}</p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 text-sm" data-testid="view-card">
            <p className="text-xs text-muted-foreground">Card</p>
            {card ? (
              <>
                <p className="mt-1 font-mono font-semibold">{maskCard(card.last4)}</p>
                <p className="text-muted-foreground">
                  <StatusPill status={card.status} label={CARD_STATUS_LABEL[card.status]} className="mr-1" /> expires {formatExpiry(card.expMonth, card.expYear)}
                  {card.status === "DECLINED" && card.declineReason ? `, reason: ${card.declineReason}` : ""}
                </p>
              </>
            ) : (
              <p className="mt-1 text-muted-foreground">No card requested.</p>
            )}
          </div>
        </div>
      </Section>

      {EARN_KINDS.map((kind, index) => {
        const info = EARN_KIND_INFO[kind];
        return (
          <Section key={kind} title={`${info.label} (${mode === "REAL" ? "real" : "demo"})`}>
            <PositionsTable positions={positions[index]} noun={info.productNoun === "pool" ? "Pool" : info.productNoun === "project" ? "Project" : "Expert"} empty={`No ${info.plural}.`} />
          </Section>
        );
      })}

      <Section title="Cold storage">
        {vault.length === 0 ? empty("Nothing in cold storage.") : (
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full text-sm" data-testid="view-vault">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="p-4 font-medium">Asset</th><th className="p-4 font-medium">Amount</th><th className="p-4 font-medium">Value</th></tr></thead>
              <tbody>
                {vault.map((v) => (
                  <tr key={v.symbol} className="border-t border-border"><td className="p-4 font-medium">{v.symbol}</td><td className="p-4 tabular-nums">{v.amount.toFixed()}</td><td className="p-4 tabular-nums">{formatUsd(v.valueUsd.toFixed(2))}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Stocks held">
        {heldStocks.length === 0 ? empty("No stocks held.") : (
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full text-sm" data-testid="view-stocks">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="p-4 font-medium">Stock</th><th className="p-4 font-medium">Quantity</th><th className="p-4 font-medium">Price</th><th className="p-4 font-medium">Value</th></tr></thead>
              <tbody>
                {heldStocks.map((s) => (
                  <tr key={s.symbol} className="border-t border-border"><td className="p-4 font-medium">{s.symbol} <span className="text-muted-foreground">{s.name}</span></td><td className="p-4 tabular-nums">{s.quantity}</td><td className="p-4 tabular-nums">{formatUsd(s.priceUsd)}</td><td className="p-4 tabular-nums">{formatUsd(s.valueUsd)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Signal purchases">
        {purchases.length === 0 ? empty("No signal purchases.") : (
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full text-sm" data-testid="view-signals">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="p-4 font-medium">Reference</th><th className="p-4 font-medium">Plan</th><th className="p-4 font-medium">Paid</th><th className="p-4 font-medium">Strength</th><th className="p-4 font-medium">Runs</th></tr></thead>
              <tbody>
                {purchases.map((p) => (
                  <tr key={p.id} className="border-t border-border"><td className="p-4 font-mono text-xs">{p.reference}</td><td className="p-4 font-medium">{p.planName}</td><td className="p-4 tabular-nums">{formatUsd(p.priceUsd)}</td><td className="p-4 tabular-nums">{p.strength}%</td><td className="p-4 whitespace-nowrap text-muted-foreground">{formatDateTime(p.startsAt)} to {formatDateTime(p.endsAt)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
