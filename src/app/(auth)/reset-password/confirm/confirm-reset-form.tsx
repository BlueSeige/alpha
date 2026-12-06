"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordField } from "@/components/auth/password-field";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { firstErrors, resetConfirmSchema } from "@/lib/validation/auth";

const INVALID_LINK = "This reset link is invalid or has expired.";

export function ConfirmResetForm({ token }: { token: string | null }) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!token) {
    return (
      <AuthCard title="Reset link problem">
        <p role="alert" className="text-sm text-destructive">
          {INVALID_LINK}
        </p>
        <Link href="/reset-password" className="mt-4 inline-block text-sm text-primary underline underline-offset-4">
          Request a new link
        </Link>
      </AuthCard>
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = resetConfirmSchema.safeParse({
      password: String(form.get("password") ?? ""),
      confirmPassword: String(form.get("confirmPassword") ?? ""),
    });
    if (!parsed.success) {
      setErrors(firstErrors(parsed.error));
      return;
    }
    setErrors({});
    setFormError(null);
    setPending(true);
    const { error } = await authClient.resetPassword({ newPassword: parsed.data.password, token: token! });
    if (error) {
      setFormError(`${INVALID_LINK} Request a new one.`);
      setPending(false);
      return;
    }
    router.push("/login?reset=1");
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <PasswordField label="New password" name="password" autoComplete="new-password" error={errors.password} />
        <PasswordField label="Repeat new password" name="confirmPassword" autoComplete="new-password" error={errors.confirmPassword} />
        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending ? "Saving…" : "Reset password"}
        </Button>
      </form>
    </AuthCard>
  );
}
