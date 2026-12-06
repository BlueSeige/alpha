import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Copy trading" };

export default function Page() {
  return (
    <ComingSoon
      title="Copy trading"
      phase={8}
      description="Copy the trades of top traders."
    />
  );
}
