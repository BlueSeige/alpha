import type { Metadata } from "next";
import { safeNextPath } from "@/lib/safe-next";
import { redirectIfSignedIn } from "@/lib/session";
import { TwoFactorForm } from "./two-factor-form";

export const metadata: Metadata = { title: "Two-factor verification" };

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const target = safeNextPath(next);
  await redirectIfSignedIn(target);
  return <TwoFactorForm next={target} />;
}
