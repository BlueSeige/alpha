import { loadViewSubject } from "@/app/view/[userId]/load";
import { NotificationsView } from "@/components/pages/notifications-view";

export default async function ViewNotifications({ params }: { params: Promise<{ userId: string }> }) {
  const { subject } = await loadViewSubject((await params).userId);
  return <NotificationsView subject={{ userId: subject.id }} />;
}
