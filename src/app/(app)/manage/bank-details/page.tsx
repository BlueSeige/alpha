import type { Metadata } from "next";
import { BankDetailForm } from "@/components/manage/bank-detail-form";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listBankDetails } from "@/lib/transfers/bank-details";

export const metadata: Metadata = { title: "Bank details" };

export default async function BankDetailsPage() {
  const admin = await requireAdmin();
  const details = await listBankDetails(prisma, admin.id);
  return (
    <section className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Bank details</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The account users are told to send bank transfers to, by country. Only enabled countries appear in the deposit dialog. Until you add one, bank transfer shows as not available.
        </p>
      </div>
      <div className="rounded-xl border border-border p-4">
        <h2 className="mb-3 font-medium">Add a country</h2>
        <BankDetailForm />
      </div>
      <div className="space-y-4" data-testid="bank-details-list">
        {details.map((detail) => (
          <div key={detail.id} className="rounded-xl border border-border p-4"><BankDetailForm detail={detail} /></div>
        ))}
      </div>
    </section>
  );
}
