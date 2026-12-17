import Link from "next/link";
import { formatDateTime } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listThreads } from "@/lib/support";

export const metadata = { title: "Support" };

export default async function SupportPage() {
  const admin = await requireAdmin();
  const threads = await listThreads(prisma, admin.id);
  return (
    <section className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Support</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Conversations from the support chat on the user pages. Newest activity first; a conversation waiting for your reply is highlighted.
        </p>
      </div>
      {threads.length === 0 && (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground" data-testid="support-empty">
          No conversations yet. When a user opens the chat and sends a message it appears here.
        </p>
      )}
      <ul className="space-y-3" data-testid="support-list">
        {threads.map((thread) => {
          const last = thread.messages.at(-1);
          return (
            <li key={thread.id} data-testid={`support-row-${thread.id}`}>
              <Link href={`/manage/support/${thread.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 hover:bg-secondary/60">
                <div className="min-w-0">
                  <p className="font-medium">
                    {thread.user.name}
                    <span className="ml-2 text-sm font-normal text-muted-foreground">{thread.user.email}</span>
                    {thread.needsReply && (
                      <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">Waiting for reply</span>
                    )}
                  </p>
                  <p className="mt-1 truncate text-sm text-muted-foreground">
                    {last ? `${last.fromAdmin ? "Support: " : "User: "}${last.body}` : "Empty conversation"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-sm">
                  <span className={thread.status === "OPEN" ? "rounded-full bg-secondary px-2 py-0.5 text-xs font-medium" : "rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"}>
                    {thread.status === "OPEN" ? "Open" : "Closed"}
                  </span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(thread.updatedAt)}</span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}