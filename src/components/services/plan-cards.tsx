import { Check } from "lucide-react";
import Link from "next/link";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { subscribeAction } from "@/actions/plans";
import { ActionForm } from "@/components/manage/action-form";
import { Notice } from "@/components/ui/notice";
import { formatUsd } from "@/lib/admin/format";
import { dec } from "@/lib/ledger/decimal";
import type { SubscribeView } from "@/lib/plans/queries";
import { cn } from "@/lib/utils";

const dateOf = (date: Date) => date.toISOString().slice(0, 10);

/** Two plan cards in the house style: the free tier and the paid plan, each with its feature list. */
export function PlanCards({ view }: { view: SubscribeView }) {
  const realUsd = dec(view.realUsd);
  return (
    <div className="grid gap-4 md:grid-cols-2" data-testid="plan-cards">
      {view.plans.map((plan) => {
        const paid = dec(plan.priceUsd).gt(0);
        const isCurrent = view.current === plan.plan;
        const affordable = realUsd.gte(plan.priceUsd);
        return (
          <section
            key={plan.plan}
            data-testid={`plan-${plan.plan}`}
            className={cn("flex flex-col rounded-2xl border bg-card p-6", isCurrent ? "border-primary" : "border-border")}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold">{plan.name}</h2>
              {isCurrent && (
                <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-medium text-primary">Your plan</span>
              )}
            </div>
            <p className="mt-3 text-3xl font-semibold">
              {paid ? formatUsd(plan.priceUsd) : "Free"}
              {paid && <span className="ml-1 text-sm font-normal text-muted-foreground">for {plan.durationDays} days</span>}
            </p>
            <ul className="mt-5 flex-1 space-y-2 text-sm">
              {plan.features.map((feature) => (
                <li key={feature} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <div className="mt-6">
              {paid ? (
                <>
                  <ActionForm
                    action={subscribeAction}
                    submitLabel={isCurrent ? `Renew for ${formatUsd(plan.priceUsd)}` : `Subscribe for ${formatUsd(plan.priceUsd)}`}
                    resetOnSuccess={false}
                    disabled={!affordable}
                    testId={`subscribe-${plan.plan}`}
                    confirm={{ message: `${formatUsd(plan.priceUsd)} will be taken from your live USD balance.` }}
                    toast={{ title: isCurrent ? "Plan renewed" : "Subscribed" }}
                    celebrate={{ title: isCurrent ? "Plan renewed" : "You are subscribed", description: `${plan.name} is active.` }}
                  >
                    <input type="hidden" name="plan" value={plan.plan} />
                  </ActionForm>
                  {isCurrent && view.expiresAt && (
                    <p className="mt-2 text-xs text-muted-foreground">Renewing adds {plan.durationDays} days to {dateOf(view.expiresAt)}.</p>
                  )}
                  {!affordable && (
                    <Notice tone="warning" compact className="mt-3">
                      Your live USD balance is <HideableAmount>{formatUsd(view.realUsd)}</HideableAmount>.{" "}
                      <Link href="/deposit" className="text-primary underline-offset-4 hover:underline">Deposit</Link> to subscribe.
                    </Notice>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{isCurrent ? "You are on this plan." : "Included with every account."}</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
