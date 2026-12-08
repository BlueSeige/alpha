"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { authClient } from "@/lib/auth-client";
import { notifyError, notifySuccess } from "@/lib/toast";
import { twoFactorErrorText } from "@/lib/toast-message";

export function TwoFactorForm({ next }: { next: string }) {
  const router = useRouter();
  const [useBackup, setUseBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Verified: the button says so while the next page loads, so a slow navigation never looks like a stuck check.
  const [redirecting, setRedirecting] = useState(false);
  // Codes already sent and refused in this sign-in, so a repeat can be explained instead of just refused again.
  const refused = useRef(new Set<string>());

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "").trim();
    if (!code) return setError(useBackup ? "Enter a backup code" : "Enter the 6-digit code");
    setError(null);
    setPending(true);
    let failure: { message?: string; status?: number } | null = null;
    try {
      const result = useBackup
        ? await authClient.twoFactor.verifyBackupCode({ code })
        : await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, ""), trustDevice: form.get("trustDevice") === "on" });
      failure = result.error ?? null;
    } catch (thrown) {
      // A refused request must still end in a visible message, never in a button stuck on "Checking…".
      console.error("[two-factor] verification request failed", thrown);
      failure = { message: "" };
    }
    if (failure) {
      const repeated = refused.current.has(code);
      refused.current.add(code);
      const message = twoFactorErrorText(failure.message, useBackup, { status: failure.status, repeated });
      setError(message);
      notifyError("Code not accepted", message);
      setPending(false);
      return;
    }
    notifySuccess("Signed in");
    setRedirecting(true);
    router.push(next);
    router.refresh();
  }

  return (
    <AuthCard title="Two-factor verification" subtitle={useBackup ? "Enter one of your backup codes" : "Enter the code from your authenticator app"}>
      <form onSubmit={onSubmit} noValidate className="space-y-4" data-testid="two-factor-login">
        <TextField
          key={useBackup ? "backup" : "totp"}
          label={useBackup ? "Backup code" : "6-digit code"}
          name="code"
          inputMode={useBackup ? "text" : "numeric"}
          autoComplete="one-time-code"
          autoFocus
        />
        {!useBackup && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="trustDevice" className="size-4 accent-primary" />
            Trust this device for 30 days
          </label>
        )}
        {error && (
          <FormError data-testid="two-factor-error">{error}</FormError>
        )}
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending && <Loader2 aria-hidden className="animate-spin" />}
          {redirecting ? "Signing you in…" : pending ? "Checking…" : "Verify"}
        </Button>
      </form>
      <div className="mt-6 space-y-2 text-sm text-muted-foreground">
        <button
          type="button"
          onClick={() => {
            setUseBackup((v) => !v);
            setError(null);
          }}
          className="text-primary underline underline-offset-4"
        >
          {useBackup ? "Use my authenticator app instead" : "Use a backup code instead"}
        </button>
        <p>
          <Link href="/login" className="text-primary underline underline-offset-4">
            Back to log in
          </Link>
        </p>
      </div>
    </AuthCard>
  );
}
