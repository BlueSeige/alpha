import type { Metadata } from "next";
import Link from "next/link";
import { PreferencesForm } from "@/components/settings/preferences-form";
import { SettingsCard, SettingsPage } from "@/components/settings/settings-page";
import { formatDateTime } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { accountLabelFor, planLabel } from "@/lib/user-display";

export const metadata: Metadata = { title: "Account" };

export default async function Page() {
  const user = await requireUser();
  const row = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { language: true, popupNotices: true, marketingEmails: true, createdAt: true, accountCurrency: true },
  });
  return (
    <SettingsPage title="Account" subtitle="Language, currency and account.">
      <SettingsCard title="Account">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Account type</dt>
            <dd className="mt-0.5 font-medium">{accountLabelFor(user.role).replace(" account", "")}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Currency</dt>
            <dd className="mt-0.5 font-medium" data-testid="account-currency">{row.accountCurrency}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Member since</dt>
            <dd className="mt-0.5 font-medium">{formatDateTime(row.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Plan</dt>
            <dd className="mt-0.5 font-medium">
              {planLabel(user.plan)}{" "}
              <Link href="/services/subscribe" className="ml-1 text-primary underline-offset-4 hover:underline">
                View plans
              </Link>
            </dd>
          </div>
        </dl>
      </SettingsCard>
      <SettingsCard title="Preferences">
        <PreferencesForm values={{ language: row.language, popupNotices: row.popupNotices, marketingEmails: row.marketingEmails }} />
      </SettingsCard>
    </SettingsPage>
  );
}
