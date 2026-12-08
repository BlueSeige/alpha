import { Lightbulb } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Metadata } from "next";
import { CloseIdeaForm, PublishIdeaForm, SignalPlanForm } from "@/components/manage/signal-forms";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listSignalPlansAdmin } from "@/lib/signals/admin";
import { DIRECTION_LABEL, SHORT_DURATION, type DurationSeconds } from "@/lib/trades/labels";
import { CAPTIONS } from "@/lib/earn/labels";

export const metadata: Metadata = { title: "Signals" };

export default async function SignalsAdminPage() {
  const admin = await requireAdmin();
  const { plans, ideas, instruments } = await listSignalPlansAdmin(prisma, admin.id);
  return (
    <section className="max-w-4xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Signals</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Signal plans users can buy, and the trade ideas their buyers can trade. Strength is entered here by hand and shown to users as a platform statistic. {CAPTIONS.statistics}
        </p>
      </div>
      <div className="rounded-xl border border-border p-4">
        <h2 className="mb-3 font-medium">Add a signal</h2>
        <SignalPlanForm />
      </div>
      <div className="grid gap-4 md:grid-cols-2" data-testid="signal-plans">
        {plans.map((plan) => (
          <div key={plan.id} className="space-y-3 rounded-xl border border-border p-4">
            <h2 className="font-medium">{plan.name} <span className="text-sm text-muted-foreground">{plan.purchases} {plan.purchases === 1 ? "purchase" : "purchases"}{plan.enabled ? "" : ", hidden"}</span></h2>
            <SignalPlanForm plan={plan} />
          </div>
        ))}
      </div>

      <div className="space-y-4">
        <h2 className="font-medium">Trade ideas</h2>
        {plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add a signal first.</p>
        ) : (
          <div className="rounded-xl border border-border p-4"><PublishIdeaForm plans={plans.map((p) => ({ id: p.id, name: p.name }))} instruments={instruments} /></div>
        )}
        {ideas.length === 0 ? (
          <EmptyState className="rounded-xl border border-border" icon={Lightbulb} title="No ideas published yet" />
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border" data-testid="ideas-list">
            {ideas.map((idea) => (
              <li key={idea.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <div>
                  <p className="font-medium">
                    {idea.symbol} {DIRECTION_LABEL[idea.direction]} x{idea.leverage}, {SHORT_DURATION[idea.durationSeconds as DurationSeconds] ?? `${idea.durationSeconds}s`}
                    <span className="ml-2 text-xs text-muted-foreground">{idea.planName} · {idea.status === "ACTIVE" ? `until ${formatDateTime(idea.expiresAt)}` : "closed"}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {idea.takeProfit ? `TP ${formatUsd(idea.takeProfit)} ` : ""}{idea.stopLoss ? `SL ${formatUsd(idea.stopLoss)} ` : ""}{idea.note}
                  </p>
                </div>
                {idea.status === "ACTIVE" && <CloseIdeaForm ideaId={idea.id} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
