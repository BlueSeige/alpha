import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Subscribe" };

export default function Page() {
  return (
    <ComingSoon
      title="Subscribe"
      phase={7}
      description="Choose a plan and unlock more features."
    />
  );
}
