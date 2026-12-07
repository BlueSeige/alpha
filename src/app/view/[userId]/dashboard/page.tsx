import { loadViewSubject } from "@/app/view/[userId]/load";
import { DashboardView } from "@/components/pages/dashboard-view";

export default async function ViewDashboard({ params }: { params: Promise<{ userId: string }> }) {
  const { subject } = await loadViewSubject((await params).userId);
  return <DashboardView subject={{ userId: subject.id }} mode="REAL" readOnly />;
}
