import type { Metadata } from "next";
import { COUNTRIES } from "@/lib/countries";
import { redirectIfSignedIn } from "@/lib/session";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage() {
  await redirectIfSignedIn();
  // Country names come from Intl, which differs between the server's Node and the visitor's browser.
  // The list is built on the server and passed down so both render identical text (no hydration mismatch).
  return <RegisterForm countries={COUNTRIES} />;
}
