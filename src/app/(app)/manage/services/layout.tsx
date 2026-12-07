import { ServicesNav } from "@/components/manage/services-nav";

export default function ServicesLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6">
      <ServicesNav />
      {children}
    </div>
  );
}
