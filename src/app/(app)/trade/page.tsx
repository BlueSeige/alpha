import type { Metadata } from "next";
import { TradeView } from "@/components/pages/trade-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";
import { isSimulation } from "@/lib/simulation";

export const metadata: Metadata = { title: "Trade" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const { symbol, side } = await searchParams;
  return <TradeView subject={{ userId: user.id }} mode={await getAccountMode()} symbol={symbol} side={side} simulation={isSimulation()} />;
}
