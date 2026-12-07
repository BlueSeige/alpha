import type { Metadata } from "next";
import { PasswordForm } from "@/components/settings/password-form";
import { SettingsCard, SettingsPage } from "@/components/settings/settings-page";
import { TwoFactorPanel } from "@/components/settings/two-factor-panel";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Security" };

export default async function Page({ searchParams }: { searchParams: Promise<{ required?: string }> }) {
  const [user, { required }] = await Promise.all([requireUser(), searchParams]);
  return (
    <SettingsPage title="Security" subtitle="Email, password and two-factor authentication.">
      {required === "1" && !user.twoFactorEnabled && (
        <p role="status" className="rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm">
          Administrator accounts must turn on two-factor authentication before using the console.
        </p>
      )}
      <SettingsCard title="Email">
        <p className="break-all text-sm font-medium" data-testid="security-email">{user.email}</p>
        <p className="text-sm text-muted-foreground">Your email address can only be changed by our support team.</p>
      </SettingsCard>
      <SettingsCard title="Password" description="Changing it signs you out of your other devices.">
        <PasswordForm />
      </SettingsCard>
      <SettingsCard title="Two-factor authentication" description="Ask for a code from an authenticator app each time you log in on a new device.">
        <TwoFactorPanel enabled={user.twoFactorEnabled} />
      </SettingsCard>
    </SettingsPage>
  );
}
