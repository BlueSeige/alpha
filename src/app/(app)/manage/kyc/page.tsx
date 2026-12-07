import type { Metadata } from "next";
import { KycQueue } from "@/components/manage/kyc-queue";
import { prisma } from "@/lib/db";
import { listKycQueue } from "@/lib/kyc/review";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "KYC" };

export default async function KycPage() {
  const admin = await requireAdmin();
  const { pending, decided } = await listKycQueue(prisma, admin.id);
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">KYC</h1>
        <p className="mt-1 text-sm text-muted-foreground">Identity verification requests. Open the documents, then approve or decline with a reason.</p>
      </div>
      <KycQueue pending={pending} decided={decided} />
    </section>
  );
}
