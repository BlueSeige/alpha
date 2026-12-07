import type { Metadata } from "next";
import { DepositView } from "@/components/pages/deposit-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Deposit" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const { q, status } = await searchParams;
  return <DepositView subject={{ userId: user.id }} mode={await getAccountMode()} filters={{ q, status }} />;
}
