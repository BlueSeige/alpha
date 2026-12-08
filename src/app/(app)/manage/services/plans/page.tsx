import { CreditCard } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Metadata } from "next";
import { PlanForm } from "@/components/manage/plan-form";
import { ReferralRateForm } from "@/components/manage/referral-rate-form";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { listPlansAdmin, listSubscriptions } from "@/lib/plans/admin";
import { requireAdmin } from "@/lib/session";
import { planLabel } from "@/lib/user-display";

export const metadata: Metadata = { title: "Plans" };

export default async function PlansPage() {
  const admin = await requireAdmin();
  const [{ plans, commissionPct }, subscriptions] = await Promise.all([listPlansAdmin(prisma, admin.id), listSubscriptions(prisma, admin.id, 25)]);
  return (
    <section className="max-w-4xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Plans</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The levels users can subscribe to. Prime only unlocks following copy-trading experts. Price changes apply to new purchases only.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2" data-testid="plans-list">
        {plans.map((plan) => (
          <div key={plan.plan} className="space-y-3 rounded-xl border border-border p-4">
            <h2 className="font-medium">{planLabel(plan.plan)} {!plan.enabled && <span className="text-sm text-muted-foreground">(hidden)</span>}</h2>
            <PlanForm plan={plan} />
          </div>
        ))}
      </div>

      <div id="referrals" className="max-w-md scroll-mt-6 space-y-3 rounded-xl border border-border p-4">
        <h2 className="font-medium">Referral commission</h2>
        <p className="text-sm text-muted-foreground">
          What a referrer earns when someone they invited buys a plan, as a percentage of the price (0 to 50). Paid on subscriptions only, never on deposits.
        </p>
        <ReferralRateForm pct={commissionPct} />
      </div>

      <div className="space-y-3">
        <h2 className="font-medium">Recent subscriptions</h2>
        {subscriptions.length === 0 ? (
          <EmptyState className="rounded-xl border border-border" icon={CreditCard} title="No subscriptions yet" />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm" data-testid="subscriptions-table">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="p-3 font-medium">Reference</th>
                  <th className="p-3 font-medium">User</th>
                  <th className="p-3 font-medium">Plan</th>
                  <th className="p-3 font-medium">Price</th>
                  <th className="p-3 font-medium">Period</th>
                </tr>
              </thead>
              <tbody>
                {subscriptions.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="p-3 font-mono text-xs">{row.reference}</td>
                    <td className="p-3">{row.userName}<span className="block text-xs text-muted-foreground">{row.userEmail}</span></td>
                    <td className="p-3">{planLabel(row.plan)}</td>
                    <td className="p-3">{formatUsd(row.priceUsd)}</td>
                    <td className="p-3 text-muted-foreground">{formatDateTime(row.startsAt)} to {formatDateTime(row.endsAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
