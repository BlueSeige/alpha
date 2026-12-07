import { ActivityPanel } from "@/components/assets/activity-panel";
import { AssetsOverview } from "@/components/assets/overview";
import { AssetsTable } from "@/components/assets/assets-table";
import type { Subject } from "@/components/pages/notifications-view";
import { loadAssetsView } from "@/lib/assets/view";
import { prisma } from "@/lib/db";
import type { AccountMode } from "@/lib/mode";
import { isSimulation } from "@/lib/simulation";
import { getDepositChoices, getWithdrawChoices } from "@/lib/transfers/queries";

type Props = { subject: Subject; mode: AccountMode; readOnly?: boolean };

export async function AssetsView({ subject, mode, readOnly = false }: Props) {
  const [data, depositChoices, withdrawAssets] = await Promise.all([
    loadAssetsView(prisma, subject.userId, mode),
    readOnly ? Promise.resolve(null) : getDepositChoices(prisma, subject.userId),
    readOnly ? Promise.resolve(null) : getWithdrawChoices(prisma, subject.userId),
  ]);
  const disabledReason = mode !== "REAL" ? "Switch to your real account to deposit or withdraw." : undefined;
  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <h1 className="sr-only">Assets</h1>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl bg-background p-6"><AssetsOverview totalUsd={data.totalUsd} cryptoPct={data.cryptoPct} fiatPct={data.fiatPct} /></div>
        <div className="min-h-64 rounded-2xl bg-background p-6"><ActivityPanel rows={data.activity} /></div>
      </div>
      <div className="rounded-2xl bg-background p-6">
        <AssetsTable rows={data.rows} depositChoices={depositChoices} withdrawAssets={withdrawAssets} disabledReason={readOnly ? undefined : disabledReason} simulation={isSimulation()} />
      </div>
    </section>
  );
}
