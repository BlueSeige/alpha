import type { Metadata } from "next";
import { ConfirmResetForm } from "./confirm-reset-form";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ConfirmResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;
  return <ConfirmResetForm token={error || !token ? null : token} />;
}
