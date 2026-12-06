import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Signals" };

export default function Page() {
  return (
    <ComingSoon
      title="Signals"
      phase={7}
      description="Trade signals published by our analysts."
    />
  );
}
