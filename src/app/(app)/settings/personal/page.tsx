import type { Metadata } from "next";
import { ProfileForm } from "@/components/settings/profile-form";
import { SettingsCard, SettingsPage } from "@/components/settings/settings-page";
import { COUNTRIES } from "@/lib/countries";
import { prisma } from "@/lib/db";
import { ensureReferralCode } from "@/lib/referrals";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Personal" };

export default async function Page() {
  const user = await requireUser();
  const row = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { firstName: true, lastName: true, country: true, phone: true, email: true, accountCurrency: true },
  });
  const referralCode = await ensureReferralCode(prisma, user.id);
  return (
    <SettingsPage title="Personal" subtitle="Your personal information.">
      <SettingsCard title="Details">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Email</dt>
            <dd className="mt-0.5 break-all font-medium" data-testid="personal-email">{row.email}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Account currency</dt>
            <dd className="mt-0.5 font-medium">{row.accountCurrency}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Referral code</dt>
            <dd className="mt-0.5 font-mono font-medium" data-testid="personal-referral-code">{referralCode}</dd>
          </div>
        </dl>
        <ProfileForm countries={COUNTRIES} values={{ firstName: row.firstName, lastName: row.lastName, country: row.country, phone: row.phone }} />
      </SettingsCard>
    </SettingsPage>
  );
}
