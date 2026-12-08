import type { Metadata } from "next";
import { RealEstateView } from "@/components/pages/real-estate-view";
import { prisma } from "@/lib/db";
import { settleEarnLazily } from "@/lib/earn/settle";
import { getAccountMode } from "@/lib/mode-server";
import { isAdmin } from "@/lib/roles";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Real Estate" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const raw = (await searchParams).tab;
  await settleEarnLazily(prisma, user.id);
  return (
    <div className="mx-auto max-w-5xl">
      <RealEstateView variant="page" userId={user.id} mode={await getAccountMode()} tab={Array.isArray(raw) ? raw[0] : raw} isAdmin={isAdmin(user.role)} />
    </div>
  );
}
