import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Investing" };

export default function Page() {
  return (
    <ComingSoon
      title="Investing"
      phase={8}
      description="Term investment plans."
    />
  );
}
