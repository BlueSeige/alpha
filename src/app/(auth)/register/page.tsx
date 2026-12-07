import type { Metadata } from "next";
import { COUNTRIES } from "@/lib/countries";
import { redirectIfSignedIn } from "@/lib/session";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await redirectIfSignedIn();
  // /register?ref=CODE pre-fills the referral field. The sign-up validator still checks it; an unknown code is simply ignored.
  const ref = (await searchParams).ref;
  const initialReferral = (Array.isArray(ref) ? ref[0] : ref)?.trim().slice(0, 32) ?? "";
  // Country names come from Intl, which differs between the server's Node and the visitor's browser.
  // The list is built on the server and passed down so both render identical text (no hydration mismatch).
  return <RegisterForm countries={COUNTRIES} initialReferral={initialReferral} />;
}
