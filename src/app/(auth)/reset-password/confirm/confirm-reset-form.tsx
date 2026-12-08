"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordField } from "@/components/auth/password-field";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { authClient } from "@/lib/auth-client";
import { notifyError } from "@/lib/toast";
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
        <FormError>{INVALID_LINK}</FormError>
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
      notifyError("Password not reset", INVALID_LINK);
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
        {formError && <FormError>{formError}</FormError>}
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending && <Loader2 aria-hidden className="animate-spin" />}
          {pending ? "Saving…" : "Reset password"}
        </Button>
      </form>
    </AuthCard>
  );
}
