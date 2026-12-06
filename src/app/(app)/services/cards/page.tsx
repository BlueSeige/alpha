import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Cards" };

export default function Page() {
  return (
    <ComingSoon
      title="Cards"
      phase={7}
      description="Request and manage your cards."
    />
  );
}
