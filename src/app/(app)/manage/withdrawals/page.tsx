import type { Metadata } from "next";
import { QueueTable } from "@/components/manage/queue-table";
import { WithdrawCodeManager } from "@/components/manage/withdraw-code-manager";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listWithdrawalCodes } from "@/lib/transfers/codes";
import { listQueue } from "@/lib/transfers/queue";

export const metadata: Metadata = { title: "Withdrawals" };

export default async function WithdrawalsPage() {
  const admin = await requireAdmin();
  const [{ pending, decided }, codes] = await Promise.all([
    listQueue(prisma, admin.id, "WITHDRAWAL"),
    listWithdrawalCodes(prisma, admin.id),
  ]);
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Withdrawals</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Withdrawal requests. The funds are already locked. Approve once you have paid it out, or decline to return the funds. A request only goes through when it carries a valid withdrawal code.
        </p>
      </div>
      <WithdrawCodeManager codes={codes} />
      <QueueTable kind="WITHDRAWAL" pending={pending} decided={decided} />
    </section>
  );
}