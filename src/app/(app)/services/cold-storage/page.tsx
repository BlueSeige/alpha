import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Cold Storage" };

export default function Page() {
  return (
    <ComingSoon
      title="Cold Storage"
      phase={7}
      description="Move assets into a locked vault."
    />
  );
}
