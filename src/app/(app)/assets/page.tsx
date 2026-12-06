import type { Metadata } from "next";
import { AssetsView } from "@/components/pages/assets-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Assets" };

export default async function Page() {
  const user = await requireUser();
  return <AssetsView subject={{ userId: user.id }} mode={await getAccountMode()} />;
}
