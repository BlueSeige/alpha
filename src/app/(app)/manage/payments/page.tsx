import type { Metadata } from "next";
import { QueueTable } from "@/components/manage/queue-table";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listQueue } from "@/lib/transfers/queue";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsPage() {
  const admin = await requireAdmin();
  const { pending, decided } = await listQueue(prisma, admin.id, "DEPOSIT");
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Payments</h1>
        <p className="mt-1 text-sm text-muted-foreground">Deposits users say they have sent. Check the payment, then confirm the amount you received or decline.</p>
      </div>
      <QueueTable kind="DEPOSIT" pending={pending} decided={decided} />
    </section>
  );
}
