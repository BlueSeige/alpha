import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/app/suspended/sign-out-button";
import { SimulationNotice } from "@/components/shell/simulation-notice";
import { prisma } from "@/lib/db";
import { getActiveRestrictions } from "@/lib/admin/restrictions";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Account suspended" };

export default async function SuspendedPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.suspendedAt) redirect("/dashboard");
  const reason = (await getActiveRestrictions(prisma, user.id)).find((r) => r.kind === "SUSPENDED")?.reason;
  return (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <div className="max-w-md">
        <h1 className="text-2xl font-semibold">Your account is suspended</h1>
        {reason && <p className="mt-3 text-muted-foreground">Reason: {reason}</p>}
        <p className="mt-3 text-muted-foreground">Contact support if you think this is a mistake.</p>
        <SignOutButton />
        <SimulationNotice className="mt-8" />
      </div>
    </main>
  );
}
