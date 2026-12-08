"use client";

import { Check, Copy, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PasswordField } from "@/components/auth/password-field";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { StatusPill } from "@/components/ui/status-pill";
import { authClient } from "@/lib/auth-client";
import { notifyError, notifySuccess } from "@/lib/toast";
import { twoFactorErrorText } from "@/lib/toast-message";

type Setup = { totpURI: string; secret: string; backupCodes: string[] };

function secretOf(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard unavailable: the value is on screen to copy by hand.
        }
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

export function TwoFactorPanel({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function fail(title: string, message: string) {
    setError(message);
    notifyError(title, message);
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    if (!password) return setError("Enter your password");
    setError(null);
    setPending(true);
    const { data, error: failure } = await authClient.twoFactor.enable({ password });
    setPending(false);
    if (failure || !data || !("totpURI" in data)) return fail("Could not start setup", failure?.message ?? "Could not start two-factor setup.");
    setSetup({ totpURI: data.totpURI, secret: secretOf(data.totpURI), backupCodes: data.backupCodes });
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from your authenticator app");
    setError(null);
    setPending(true);
    const { error: failure } = await authClient.twoFactor.verifyTotp({ code });
    setPending(false);
    if (failure) return fail("Code not accepted", twoFactorErrorText(failure.message, false));
    setSetup(null);
    notifySuccess("Two-factor is on", "You will be asked for a code each time you sign in.");
    router.refresh();
  }

  async function disable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    if (!password) return setError("Enter your password");
    setError(null);
    setPending(true);
    const { error: failure } = await authClient.twoFactor.disable({ password });
    setPending(false);
    if (failure) return fail("Could not turn it off", failure.message ?? "Could not turn off two-factor authentication.");
    notifySuccess("Two-factor is off", "Your account is protected by your password only.");
    router.refresh();
  }

  const errorLine = error && <FormError>{error}</FormError>;

  if (setup) {
    return (
      <form onSubmit={confirm} noValidate className="space-y-5" data-testid="two-factor-setup">
        <div className="space-y-2">
          <p className="text-sm font-medium">1. Add the key to your authenticator app</p>
          <p className="text-sm text-muted-foreground">Choose &quot;enter a setup key&quot; in the app and paste this key, or open the link on the device that has the app.</p>
          <div className="flex items-center gap-2">
            <code data-testid="two-factor-secret" className="min-w-0 flex-1 break-all rounded-lg bg-background px-3 py-2 text-sm">{setup.secret}</code>
            <CopyButton value={setup.secret} label="Copy setup key" />
          </div>
          <div className="flex items-center gap-2">
            <code data-testid="two-factor-uri" className="min-w-0 flex-1 break-all rounded-lg bg-background px-3 py-2 text-xs text-muted-foreground">{setup.totpURI}</code>
            <CopyButton value={setup.totpURI} label="Copy setup link" />
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">2. Save your backup codes</p>
          <p className="text-sm text-muted-foreground">Each code works once if you lose your device. They are shown only now.</p>
          <ul data-testid="two-factor-backup-codes" className="grid grid-cols-2 gap-2 rounded-lg bg-background p-3 font-mono text-sm">
            {setup.backupCodes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
          <CopyButton value={setup.backupCodes.join("\n")} label="Copy backup codes" />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">3. Enter the 6-digit code to finish</p>
          <TextField label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} />
        </div>
        {errorLine}
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending && <Loader2 aria-hidden className="animate-spin" />}
          {pending ? "Checking…" : "Turn on two-factor"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={enabled ? disable : start} noValidate className="space-y-4" data-testid={enabled ? "two-factor-disable" : "two-factor-enable"}>
      <p className="flex items-center gap-2 text-sm">
        Status:
        <StatusPill data-testid="two-factor-state" status={enabled ? "ACTIVE" : "NOT_SUBMITTED"} label={enabled ? "On" : "Off"} />
      </p>
      <PasswordField label="Your password" name="password" autoComplete="current-password" />
      {errorLine}
      <Button type="submit" size="lg" variant={enabled ? "destructive" : "default"} className="h-11 w-full" disabled={pending}>
        {pending && <Loader2 aria-hidden className="animate-spin" />}
        {pending ? "Working…" : enabled ? "Turn off two-factor" : "Set up two-factor"}
      </Button>
    </form>
  );
}
