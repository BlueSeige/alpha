import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Trade" };

export default function Page() {
  return (
    <ComingSoon
      title="Trade"
      phase={4}
      description="Charts and the buy, sell and convert ticket."
    />
  );
}
