import type { Metadata } from "next";
import { KycForm } from "@/components/settings/kyc-form";
import { Notice } from "@/components/ui/notice";
import { StatusPill } from "@/components/ui/status-pill";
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
          <p data-testid="kyc-status" className="flex items-center gap-2">
            <StatusPill status="VERIFIED" className="px-3 py-1 text-sm" />
          </p>
        )}
        {kyc.status === "PENDING" && (
          <div data-testid="kyc-status" className="space-y-1">
            <p><StatusPill status="PENDING" label="Under review" className="px-3 py-1 text-sm" /></p>
            <p className="text-sm text-muted-foreground">
              We received your documents{kyc.submittedAt ? ` on ${formatDateTime(kyc.submittedAt)}` : ""}. We will notify you when they have been reviewed.
            </p>
          </div>
        )}
        {kyc.status === "UNVERIFIED" && (
          <div data-testid="kyc-status" className="space-y-2">
            <p><StatusPill status="NOT_SUBMITTED" label="Unverified" className="px-3 py-1 text-sm" /></p>
            {kyc.rejection && (
              <Notice tone="danger" data-testid="kyc-rejection">Your last submission was declined: {kyc.rejection.reason}</Notice>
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
