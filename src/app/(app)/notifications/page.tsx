import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";

export const metadata: Metadata = { title: "Notifications" };

export default function Page() {
  return (
    <ComingSoon
      title="Notifications"
      phase={6}
      description="Alerts about deposits, withdrawals and account changes."
    />
  );
}
