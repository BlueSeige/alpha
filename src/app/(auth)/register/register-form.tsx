"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { PasswordField } from "@/components/auth/password-field";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { authClient } from "@/lib/auth-client";
import { notifyError, notifySuccess } from "@/lib/toast";
import { DIAL_CODES, type Country } from "@/lib/countries";
import { CURRENCIES, firstErrors, registerSchema, toSignUpPayload } from "@/lib/validation/auth";

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

export function RegisterForm({ countries, initialReferral = "" }: { countries: Country[]; initialReferral?: string }) {
  const router = useRouter();
  const [country, setCountry] = useState("");
  const [dialCode, setDialCode] = useState("+1");
  const [showReferral, setShowReferral] = useState(initialReferral !== "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function onCountryChange(code: string) {
    setCountry(code);
    const dial = countries.find((c) => c.code === code)?.dialCode;
    if (dial) setDialCode(dial);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = registerSchema.safeParse({
      firstName: text(form, "firstName"),
      lastName: text(form, "lastName"),
      email: text(form, "email"),
      country,
      dialCode,
      phone: text(form, "phone"),
      password: text(form, "password"),
      confirmPassword: text(form, "confirmPassword"),
      accountCurrency: text(form, "accountCurrency"),
      referralCode: showReferral ? text(form, "referralCode") : undefined,
    });
    if (!parsed.success) {
      setErrors(firstErrors(parsed.error));
      setFormError(null);
      return;
    }
    setErrors({});
    setFormError(null);
    setPending(true);
    const { error } = await authClient.signUp.email(toSignUpPayload(parsed.data));
    if (error) {
      const duplicate = error.status === 422 || /exist/i.test(error.message ?? "");
      const message = duplicate
        ? "An account with this email already exists. Log in instead."
        : (error.message ?? "Could not create your account. Please try again.");
      setFormError(message);
      notifyError("Account not created", message);
      setPending(false);
      return;
    }
    notifySuccess("Welcome aboard", "Your account is ready.");
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <AuthCard title="Get started" subtitle="Create a new account">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <TextField label="First name" name="firstName" autoComplete="given-name" error={errors.firstName} />
          <TextField label="Last name" name="lastName" autoComplete="family-name" error={errors.lastName} />
        </div>
        <TextField label="Email address" name="email" type="email" autoComplete="email" error={errors.email} />
        <SelectField
          label="Country"
          name="country"
          value={country}
          onChange={(e) => onCountryChange(e.target.value)}
          error={errors.country}
        >
          <option value="">Select your country</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-[7rem_1fr] gap-3">
          <SelectField label="Dial code" name="dialCode" value={dialCode} onChange={(e) => setDialCode(e.target.value)}>
            {DIAL_CODES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </SelectField>
          <TextField label="Phone number" name="phone" type="tel" autoComplete="tel-national" error={errors.phone} />
        </div>
        <PasswordField label="Password" name="password" autoComplete="new-password" placeholder="Min. of 8 characters" error={errors.password} />
        <PasswordField label="Repeat password" name="confirmPassword" autoComplete="new-password" error={errors.confirmPassword} />
        <SelectField label="Account currency" name="accountCurrency" defaultValue="USD" error={errors.accountCurrency}>
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </SelectField>
        {showReferral ? (
          <TextField label="Referral code" name="referralCode" autoComplete="off" defaultValue={initialReferral} error={errors.referralCode} />
        ) : (
          <button
            type="button"
            onClick={() => setShowReferral(true)}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Have a referral code?
          </button>
        )}
        {formError && <FormError>{formError}</FormError>}
        <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
          {pending && <Loader2 aria-hidden className="animate-spin" />}
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted-foreground">
        Have an account?{" "}
        <Link href="/login" className="text-primary underline underline-offset-4">
          Log in
        </Link>
      </p>
    </AuthCard>
  );
}
