import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Connect wallet" };

export default function Page() {
  return (
    <ComingSoon
      title="Connect wallet"
      phase={7}
      description="Link an external wallet."
    />
  );
}
