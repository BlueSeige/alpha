import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Real Estate" };

export default function Page() {
  return (
    <ComingSoon
      title="Real Estate"
      phase={8}
      description="Property listings and shares."
    />
  );
}
