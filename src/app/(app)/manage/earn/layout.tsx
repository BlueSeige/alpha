import { EarnAdminNav } from "@/components/manage/earn-nav";

export default function EarnLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6">
      <EarnAdminNav />
      {children}
    </div>
  );
}
