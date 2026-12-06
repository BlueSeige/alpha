import { parsePhoneNumberFromString } from "libphonenumber-js";
import { z } from "zod";
import { isCountryCode } from "@/lib/countries";

export const CURRENCIES = ["USD", "EUR", "GBP"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

const emailField = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));

const passwordField = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(MAX_PASSWORD_LENGTH, "Password is too long");

const nameField = (label: string) =>
  z.string().trim().min(1, `${label} is required`).max(60, `${label} is too long`);

/** Combine a dial code with the national digits and return E.164 if it is a valid number, else null. */
export function normalizePhone(dialCode: string, national: string): string | null {
  const digits = national.replace(/\D/g, "");
  if (!digits) return null;
  const parsed = parsePhoneNumberFromString(`${dialCode}${digits}`);
  return parsed?.isValid() ? parsed.number : null;
}

export const registerSchema = z
  .object({
    firstName: nameField("First name"),
    lastName: nameField("Last name"),
    email: emailField,
    country: z.string().refine(isCountryCode, "Select your country"),
    dialCode: z.string().regex(/^\+\d{1,4}$/, "Select a dial code"),
    phone: z.string().trim().min(1, "Phone number is required"),
    password: passwordField,
    confirmPassword: z.string().min(1, "Repeat your password"),
    accountCurrency: z.enum(CURRENCIES, { error: "Select an account currency" }),
    referralCode: z
      .string()
      .trim()
      .max(32, "Referral code is too long")
      .regex(/^[A-Za-z0-9_-]*$/, "Referral code can only contain letters, numbers, - and _")
      .optional(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  })
  .refine((d) => normalizePhone(d.dialCode, d.phone) !== null, {
    path: ["phone"],
    message: "Enter a valid phone number",
  });

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password"),
});

export const resetRequestSchema = z.object({ email: emailField });

export const resetConfirmSchema = z
  .object({ password: passwordField, confirmPassword: z.string().min(1, "Repeat your password") })
  .refine((d) => d.password === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

const referralCodeField = z
  .string()
  .trim()
  .max(32, "Referral code is too long")
  .regex(/^[A-Za-z0-9_-]*$/, "Referral code can only contain letters, numbers, - and _");

/**
 * Server-side validators for the extra sign-up fields (wired into Better Auth in src/lib/auth.ts).
 * The browser form validates too, but a direct POST to /api/auth/sign-up/email skips it.
 */
export const serverFieldValidators = {
  firstName: nameField("First name"),
  lastName: nameField("Last name"),
  country: z.string().refine(isCountryCode, "Select your country"),
  phone: z
    .string()
    .refine((value) => value.startsWith("+") && parsePhoneNumberFromString(value)?.isValid() === true, "Enter a valid phone number"),
  accountCurrency: z.enum(CURRENCIES, { error: "Select an account currency" }),
  referredByCode: referralCodeField,
};

/** The body sent to Better Auth's sign-up. It never contains a role: roles are not client-settable. */
export function toSignUpPayload(input: RegisterInput) {
  const phone = normalizePhone(input.dialCode, input.phone);
  if (!phone) throw new Error("Invalid phone number");
  return {
    email: input.email,
    password: input.password,
    name: `${input.firstName} ${input.lastName}`,
    firstName: input.firstName,
    lastName: input.lastName,
    country: input.country,
    phone,
    accountCurrency: input.accountCurrency,
    referredByCode: input.referralCode ? input.referralCode : undefined,
  };
}

/** First error message per field, keyed by field name. */
export function firstErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
