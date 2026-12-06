import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Mining" };

export default function Page() {
  return (
    <ComingSoon
      title="Mining"
      phase={8}
      description="Cloud mining contracts."
    />
  );
}
