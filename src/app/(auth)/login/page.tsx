import type { Metadata } from "next";
import { safeNextPath } from "@/lib/safe-next";
import { redirectIfSignedIn } from "@/lib/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const { next, reset } = await searchParams;
  const target = safeNextPath(next);
  await redirectIfSignedIn(target);
  return <LoginForm next={target} passwordWasReset={reset === "1"} />;
}
