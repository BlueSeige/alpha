import type { Metadata } from "next";
import { redirectIfSignedIn } from "@/lib/session";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage() {
  await redirectIfSignedIn();
  return <RegisterForm />;
}
