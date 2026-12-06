import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";
import { RestrictionBanner } from "@/components/shell/restriction-banner";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Withdraw" };

export default async function Page() {
  const user = await requireUser();
  return (
    <>
      <RestrictionBanner userId={user.id} kind="WITHDRAWALS_LOCKED" />
      <ComingSoon
        title="Withdraw"
        phase={3}
        description="Withdraw to your saved payout methods from here."
      />
    </>
  );
}
