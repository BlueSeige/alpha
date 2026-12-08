import type { Metadata } from "next";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { PlanCards } from "@/components/services/plan-cards";
import { formatUsd } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { loadSubscribeView } from "@/lib/plans/queries";
import { requireUser } from "@/lib/session";
import { planLabel } from "@/lib/user-display";

export const metadata: Metadata = { title: "Subscribe" };

export default async function Page() {
  const user = await requireUser();
  const view = await loadSubscribeView(prisma, user.id);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Subscribe</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose a plan. A plan is paid from your live USD balance, whichever account is active, and belongs to you rather than to one account.
        </p>
      </div>
      <section className="grid gap-3 rounded-2xl border border-border bg-card p-5 text-sm sm:grid-cols-3">
        <div>
          <p className="text-muted-foreground">Your plan</p>
          <p className="mt-0.5 text-base font-semibold" data-testid="current-plan">{planLabel(view.current)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Active until</p>
          <p className="mt-0.5 text-base font-semibold" data-testid="plan-expiry">{view.expiresAt ? view.expiresAt.toISOString().slice(0, 10) : "-"}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Live USD balance</p>
          <p className="mt-0.5 text-base font-semibold"><HideableAmount>{formatUsd(view.realUsd)}</HideableAmount></p>
        </div>
      </section>
      <PlanCards view={view} />
      {view.history.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold">Your subscriptions</h2>
          <ul className="mt-3 divide-y divide-border text-sm">
            {view.history.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-medium">{planLabel(row.plan)} <span className="font-mono text-xs text-muted-foreground">{row.reference}</span></span>
                <span className="text-muted-foreground">
                  {row.startsAt.toISOString().slice(0, 10)} to {row.endsAt.toISOString().slice(0, 10)} · {formatUsd(row.priceUsd)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
