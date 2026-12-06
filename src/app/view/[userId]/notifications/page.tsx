import { NotificationsView } from "@/components/pages/notifications-view";

export default async function ViewNotifications({ params }: { params: Promise<{ userId: string }> }) {
  return <NotificationsView subject={{ userId: (await params).userId }} />;
}
