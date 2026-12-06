import { Bell } from "lucide-react";
import Link from "next/link";
import { badgeCount } from "@/lib/user-display";

export function NotificationsBell({ count }: { count: number }) {
  const badge = badgeCount(count);
  return (
    <Link
      href="/notifications"
      aria-label={badge ? `Notifications, ${badge} unread` : "Notifications"}
      className="relative grid size-11 place-items-center rounded-xl transition-colors hover:bg-secondary"
    >
      <Bell className="size-5" />
      {badge && (
        <span
          data-testid="notification-count"
          className="absolute -right-1 -top-1 rounded-full bg-destructive px-1.5 text-[10px] font-bold leading-4 text-white"
        >
          {badge}
        </span>
      )}
    </Link>
  );
}
