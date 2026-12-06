import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Referrals" };

export default function Page() {
  return (
    <ComingSoon
      title="Referrals"
      phase={8}
      description="Invite friends and earn commissions."
    />
  );
}
