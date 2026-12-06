import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Withdraw" };

export default function Page() {
  return (
    <ComingSoon
      title="Withdraw"
      phase={3}
      description="Withdraw to your saved payout methods from here."
    />
  );
}
