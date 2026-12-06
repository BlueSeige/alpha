import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Deposit" };

export default function Page() {
  return (
    <ComingSoon
      title="Deposit"
      phase={3}
      description="Deposit addresses and deposit notices will appear here."
    />
  );
}
