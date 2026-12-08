"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { Notice } from "@/components/ui/notice";
import { authClient } from "@/lib/auth-client";
import { notifyError, notifySuccess } from "@/lib/toast";
import { firstErrors, resetRequestSchema } from "@/lib/validation/auth";

export function RequestResetForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = resetRequestSchema.safeParse({ email: String(form.get("email") ?? "") });
    if (!parsed.success) {
      setErrors(firstErrors(parsed.error));
      return;
    }
    setErrors({});
    setFormError(null);
    setPending(true);
    const { error } = await authClient.requestPasswordReset({
      email: parsed.data.email,
      redirectTo: "/reset-password/confirm",
    });
    setPending(false);
    if (error) {
      setFormError("Could not send the reset link. Please try again.");
      notifyError("Reset link not sent", "Please try again in a moment.");
      return;
    }
    // Same message whether or not the email has an account, so this cannot be used to probe for users.
    setSent(true);
    notifySuccess("Check your email", "If an account exists for that address, a reset link is on its way.");
  }

  return (
    <AuthCard title="Reset your password" subtitle="We'll email you a link to choose a new one">
      {sent ? (
        <Notice tone="success">If an account exists for that email, we&apos;ve sent a reset link. It expires in 1 hour.</Notice>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <TextField label="Email address" name="email" type="email" autoComplete="email" error={errors.email} />
          {formError && <FormError>{formError}</FormError>}
          <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
            {pending && <Loader2 aria-hidden className="animate-spin" />}
            {pending ? "Sending…" : "Send reset link"}
          </Button>
        </form>
      )}
      <p className="mt-6 text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link href="/login" className="text-primary underline underline-offset-4">
          Log in
        </Link>
      </p>
    </AuthCard>
  );
}
