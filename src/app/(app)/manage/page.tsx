import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Manage" };

export default async function ManagePage() {
  await requireAdmin();
  return (
    <ComingSoon
      title="Admin console"
      phase={2}
      description="User management, funding, wallet addresses and the deposit and withdrawal queues will live here."
    />
  );
}
