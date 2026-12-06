import { requireAdmin } from "@/lib/session";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return <>{children}</>;
}
