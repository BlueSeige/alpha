import type { Metadata } from "next";
import { NotificationsView } from "@/components/pages/notifications-view";
import { MarkRead } from "@/components/shell/mark-read";
import { unreadCount } from "@/lib/admin/notify";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function Page() {
  const user = await requireUser();
  const unread = await unreadCount(prisma, user.id);
  return (
    <>
      <MarkRead hasUnread={unread > 0} />
      <NotificationsView subject={{ userId: user.id }} />
    </>
  );
}
