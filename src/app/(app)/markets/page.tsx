import type { Metadata } from "next";
import { MarketsView } from "@/components/pages/markets-view";
import { requireUser } from "@/lib/session";
import { isSimulation } from "@/lib/simulation";

export const metadata: Metadata = { title: "Markets" };

export default async function Page() {
  const user = await requireUser();
  return <MarketsView subject={{ userId: user.id }} simulation={isSimulation()} />;
}
