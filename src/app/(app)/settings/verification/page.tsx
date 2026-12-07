import { BadgeCheck, Clock3, ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import { KycForm } from "@/components/settings/kyc-form";
import { SettingsCard, SettingsPage } from "@/components/settings/settings-page";
import { formatDateTime } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { myKycStatus } from "@/lib/kyc/review";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Verification" };

export default async function Page() {
  const user = await requireUser();
  const kyc = await myKycStatus(prisma, user.id);
  return (
    <SettingsPage title="Verification" subtitle="Verification and confirmation of identity.">
      <SettingsCard title="Status">
        {kyc.status === "VERIFIED" && (
          <p data-testid="kyc-status" className="flex items-center gap-2 text-sm font-medium text-emerald-400">
            <BadgeCheck className="size-5" /> Verified
          </p>
        )}
        {kyc.status === "PENDING" && (
          <div data-testid="kyc-status" className="space-y-1">
            <p className="flex items-center gap-2 text-sm font-medium text-amber-400">
              <Clock3 className="size-5" /> Under review
            </p>
            <p className="text-sm text-muted-foreground">
              We received your documents{kyc.submittedAt ? ` on ${formatDateTime(kyc.submittedAt)}` : ""}. We will notify you when they have been reviewed.
            </p>
          </div>
        )}
        {kyc.status === "UNVERIFIED" && (
          <div data-testid="kyc-status" className="space-y-2">
            <p className="flex items-center gap-2 text-sm font-medium">
              <ShieldAlert className="size-5 text-muted-foreground" /> Unverified
            </p>
            {kyc.rejection && (
              <p role="status" data-testid="kyc-rejection" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
                Your last submission was declined: {kyc.rejection.reason}
              </p>
            )}
          </div>
        )}
      </SettingsCard>
      {kyc.status === "UNVERIFIED" && (
        <SettingsCard title="Upload your documents" description="Choose a government-issued document and add a selfie holding it.">
          <KycForm />
        </SettingsCard>
      )}
    </SettingsPage>
  );
}
