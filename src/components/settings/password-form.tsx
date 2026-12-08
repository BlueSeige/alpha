"use client";

import { useState, type FormEvent } from "react";
import { PasswordField } from "@/components/auth/password-field";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { authClient } from "@/lib/auth-client";
import { notifyError, notifySuccess } from "@/lib/toast";
import { firstErrors, resetConfirmSchema } from "@/lib/validation/auth";

export function PasswordForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get("currentPassword") ?? "");
    const parsed = resetConfirmSchema.safeParse({
      password: String(data.get("password") ?? ""),
      confirmPassword: String(data.get("confirmPassword") ?? ""),
    });
    setFormError(null);
    const next: Record<string, string> = parsed.success ? {} : firstErrors(parsed.error);
    if (!currentPassword) next.currentPassword = "Enter your current password";
    setErrors(next);
    if (!parsed.success || next.currentPassword) return;
    setPending(true);
    const { error } = await authClient.changePassword({
      currentPassword,
      newPassword: parsed.data.password,
      revokeOtherSessions: true,
    });
    setPending(false);
    if (error) {
      const message = error.message ?? "Could not change your password. Please try again.";
      setFormError(message);
      notifyError("Password not changed", message);
      return;
    }
    form.reset();
    notifySuccess("Password changed", "You were signed out of your other devices.");
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4" data-testid="password-form">
      <PasswordField label="Current password" name="currentPassword" autoComplete="current-password" error={errors.currentPassword} />
      <PasswordField label="New password" name="password" autoComplete="new-password" placeholder="Min. of 8 characters" error={errors.password} />
      <PasswordField label="Repeat new password" name="confirmPassword" autoComplete="new-password" error={errors.confirmPassword} />
      {formError && <FormError>{formError}</FormError>}
      <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
        {pending && <Loader2 aria-hidden className="animate-spin" />}
        {pending ? "Saving…" : "Change password"}
      </Button>
    </form>
  );
}
