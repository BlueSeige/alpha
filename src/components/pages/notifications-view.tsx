import { formatDateTime } from "@/lib/admin/format";
import { listNotifications } from "@/lib/admin/notify";
import { prisma } from "@/lib/db";

export type Subject = { userId: string };

/** Lists the subject's notifications. It never marks anything read: reading is the user's own action. */
export async function NotificationsView({ subject }: { subject: Subject }) {
  const { rows } = await listNotifications(prisma, subject.userId);
  return (
    <section className="mx-auto max-w-2xl">
      <h1 className="text-xl font-semibold">Notifications</h1>
      <ul className="mt-6 space-y-3" data-testid="notifications-list">
        {rows.map((n) => (
          <li key={n.id} className="rounded-xl border border-border bg-background p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">{n.title}</p>
              <p className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</p>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{n.body}</p>
          </li>
        ))}
        {rows.length === 0 && <li className="py-16 text-center text-muted-foreground">You have no notifications.</li>}
      </ul>
    </section>
  );
}
