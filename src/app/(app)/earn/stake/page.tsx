import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Stake" };

export default function Page() {
  return (
    <ComingSoon
      title="Stake"
      phase={8}
      description="Stake assets and earn rewards."
    />
  );
}
