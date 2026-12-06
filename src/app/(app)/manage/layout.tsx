import { ManageTabs } from "@/components/manage/manage-tabs";
import { requireAdmin } from "@/lib/session";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ManageTabs />
      {children}
    </div>
  );
}
