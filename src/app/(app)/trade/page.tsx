import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";
import { RestrictionBanner } from "@/components/shell/restriction-banner";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Trade" };

export default async function Page() {
  const user = await requireUser();
  return (
    <>
      <RestrictionBanner userId={user.id} kind="TRADING_LOCKED" />
      <ComingSoon
        title="Trade"
        phase={4}
        description="Charts and the buy, sell and convert ticket."
      />
    </>
  );
}
