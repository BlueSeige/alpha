import type { Metadata } from "next";
import { DashboardView } from "@/components/pages/dashboard-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Page() {
  const user = await requireUser();
  return <DashboardView subject={{ userId: user.id }} mode={await getAccountMode()} />;
}
