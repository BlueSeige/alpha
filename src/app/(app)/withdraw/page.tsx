import type { Metadata } from "next";
import { WithdrawView } from "@/components/pages/withdraw-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Withdraw" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const { q, status } = await searchParams;
  return <WithdrawView subject={{ userId: user.id }} mode={await getAccountMode()} filters={{ q, status }} />;
}
