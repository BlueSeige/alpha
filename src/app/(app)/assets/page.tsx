import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Assets" };

export default function Page() {
  return (
    <ComingSoon
      title="Assets"
      phase={3}
      description="All of your assets in one place."
    />
  );
}
