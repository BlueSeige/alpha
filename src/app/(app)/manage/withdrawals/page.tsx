import type { Metadata } from "next";
import { QueueTable } from "@/components/manage/queue-table";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listQueue } from "@/lib/transfers/queue";

export const metadata: Metadata = { title: "Withdrawals" };

export default async function WithdrawalsPage() {
  const admin = await requireAdmin();
  const { pending, decided } = await listQueue(prisma, admin.id, "WITHDRAWAL");
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Withdrawals</h1>
        <p className="mt-1 text-sm text-muted-foreground">Withdrawal requests. The funds are already locked. Approve once you have paid it out, or decline to return the funds.</p>
      </div>
      <QueueTable kind="WITHDRAWAL" pending={pending} decided={decided} />
    </section>
  );
}
