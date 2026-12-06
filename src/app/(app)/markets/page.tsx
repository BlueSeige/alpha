import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Markets" };

export default function Page() {
  return (
    <ComingSoon
      title="Markets"
      phase={4}
      description="Live prices, watchlists and market data."
    />
  );
}
