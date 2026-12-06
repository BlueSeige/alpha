"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { markNotificationsReadAction } from "@/actions/notifications";

export function MarkRead({ hasUnread }: { hasUnread: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!hasUnread) return;
    markNotificationsReadAction().then(() => router.refresh());
  }, [hasUnread, router]);
  return null;
}
