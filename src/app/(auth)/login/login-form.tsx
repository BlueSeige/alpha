"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordField } from "@/components/auth/password-field";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { Notice } from "@/components/ui/notice";
import { authClient } from "@/lib/auth-client";
import { notifyError } from "@/lib/toast";
import { firstErrors, loginSchema } from "@/lib/validation/auth";

export function LoginForm({ next, passwordWasReset }: { next: string; passwordWasReset: boolean }) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = loginSchema.safeParse({
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    });
    if (!parsed.success) {
      setErrors(firstErrors(parsed.error));
      setFormError(null);
      return;
    }
    setErrors({});
    setFormError(null);
    setPending(true);
    const { data, error } = await authClient.signIn.email({
      email: parsed.data.email,
      password: parsed.data.password,
    });
    if (error) {
      const message = error.message ?? "Could not log in. Please try again.";
      setFormError(message);
      notifyError("Could not log in", message);
      setPending(false);
      return;
    }
    // With 2FA on, the plugin's client hook sends the browser to /login/two-factor; do not navigate on top of it.
    if ((data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) return;
    router.push(next);
    router.refresh();
  }

  return (
    <AuthCard title="Welcome back!" subtitle="Log in to your account">
      {passwordWasReset && (
        <Notice tone="success" className="mb-4">Your password has been reset. Log in with your new password.</Notice>
      )}
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label="Email address" name="email" type="email" autoComplete="email" error={errors.email} />
        <PasswordField label="Password" name="password" autoComplete="current-password" error={errors.password} />
        {formError && <FormError>{formError}</FormError>}
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending && <Loader2 aria-hidden className="animate-spin" />}
          {pending ? "Logging in…" : "Log in"}
        </Button>
      </form>
      <div className="mt-6 space-y-2 text-sm text-muted-foreground">
        <p>
          Don&apos;t have an account?{" "}
          <Link href="/register" className="text-primary underline underline-offset-4">
            Register
          </Link>
        </p>
        <p>
          Forgot your password?{" "}
          <Link href="/reset-password" className="text-primary underline underline-offset-4">
            Reset
          </Link>
        </p>
      </div>
    </AuthCard>
  );
}
