import { DashboardView } from "@/components/pages/dashboard-view";

export default async function ViewDashboard({ params }: { params: Promise<{ userId: string }> }) {
  return <DashboardView subject={{ userId: (await params).userId }} />;
}
