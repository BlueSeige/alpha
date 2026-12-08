import type { Metadata } from "next";
import { EarnView } from "@/components/pages/earn-view";
import { prisma } from "@/lib/db";
import { settleEarnLazily } from "@/lib/earn/settle";
import { getAccountMode } from "@/lib/mode-server";
import { isAdmin } from "@/lib/roles";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Mining" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const raw = (await searchParams).tab;
  await settleEarnLazily(prisma, user.id);
  return <EarnView kind="MINING" userId={user.id} mode={await getAccountMode()} tab={Array.isArray(raw) ? raw[0] : raw} isAdmin={isAdmin(user.role)} />;
}
