import type { Metadata } from "next";
import { DashboardView } from "@/components/pages/dashboard-view";
import { prisma } from "@/lib/db";
import { settleEarnLazily } from "@/lib/earn/settle";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Page() {
  const user = await requireUser();
  // Pays this user's matured earn positions before the balances are read. Never throws.
  await settleEarnLazily(prisma, user.id);
  return <DashboardView subject={{ userId: user.id }} mode={await getAccountMode()} />;
}
