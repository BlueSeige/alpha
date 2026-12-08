import { Notice } from "@/components/ui/notice";
import type { Subject } from "@/components/pages/notifications-view";
import { RestrictionBanner } from "@/components/shell/restriction-banner";
import { TransferFilters } from "@/components/transfers/transfer-filters";
import { TransferTable } from "@/components/transfers/transfer-table";
import { WithdrawLauncher } from "@/components/transfers/withdraw-launcher";
import { prisma } from "@/lib/db";
import type { AccountMode } from "@/lib/mode";
import { isSimulation } from "@/lib/simulation";
import { getWithdrawChoices, listTransfers } from "@/lib/transfers/queries";

type Props = { subject: Subject; mode: AccountMode; filters: { q?: string; status?: string }; readOnly?: boolean };

/** The withdrawal list and, unless read-only, the dialog. Takes the subject, so the admin's "view as user" can reuse it. */
export async function WithdrawView({ subject, mode, filters, readOnly = false }: Props) {
  const [rows, assets] = await Promise.all([
    listTransfers(prisma, subject.userId, "WITHDRAWAL", filters),
    readOnly ? Promise.resolve(null) : getWithdrawChoices(prisma, subject.userId),
  ]);
  const disabledReason = mode !== "REAL" ? "Switch to your real account to make a withdrawal." : undefined;
  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <RestrictionBanner userId={subject.userId} kind="WITHDRAWALS_LOCKED" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-semibold">Withdrawals</h1>
          {assets && <WithdrawLauncher assets={assets} disabledReason={disabledReason} simulation={isSimulation()} />}
        </div>
        <TransferFilters q={filters.q ?? ""} status={filters.status ?? ""} placeholder="Search for withdrawals" />
      </div>
      {disabledReason && assets && <Notice tone="warning" compact>{disabledReason}</Notice>}
      <TransferTable rows={rows} kind="WITHDRAWAL" filtered={Boolean(filters.q || filters.status)} />
    </section>
  );
}
