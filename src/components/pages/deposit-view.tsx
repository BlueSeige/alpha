import { Notice } from "@/components/ui/notice";
import type { Subject } from "@/components/pages/notifications-view";
import { DepositLauncher } from "@/components/transfers/deposit-launcher";
import { TransferFilters } from "@/components/transfers/transfer-filters";
import { TransferTable } from "@/components/transfers/transfer-table";
import { prisma } from "@/lib/db";
import type { AccountMode } from "@/lib/mode";
import { isSimulation } from "@/lib/simulation";
import { getDepositChoices, listTransfers } from "@/lib/transfers/queries";

type Props = { subject: Subject; mode: AccountMode; filters: { q?: string; status?: string }; readOnly?: boolean };

/** The deposit list and, unless read-only, the dialog. Takes the subject, so the admin's "view as user" can reuse it. */
export async function DepositView({ subject, mode, filters, readOnly = false }: Props) {
  const [rows, choices] = await Promise.all([
    listTransfers(prisma, subject.userId, "DEPOSIT", filters),
    readOnly ? Promise.resolve(null) : getDepositChoices(prisma, subject.userId),
  ]);
  const disabledReason = mode !== "REAL" ? "Switch to your real account to make a deposit." : undefined;
  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-semibold">Deposits</h1>
          {choices && <DepositLauncher choices={choices} disabledReason={disabledReason} simulation={isSimulation()} />}
        </div>
        <TransferFilters q={filters.q ?? ""} status={filters.status ?? ""} placeholder="Search for deposits" />
      </div>
      {disabledReason && choices && <Notice tone="warning" compact>{disabledReason}</Notice>}
      <TransferTable rows={rows} kind="DEPOSIT" filtered={Boolean(filters.q || filters.status)} />
    </section>
  );
}
