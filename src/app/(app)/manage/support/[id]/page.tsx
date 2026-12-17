import { notFound } from "next/navigation";
import { replySupportAction, setSupportStatusAction } from "@/actions/admin/support";
import { ActionForm } from "@/components/manage/action-form";
import { TextareaField } from "@/components/manage/textarea-field";
import { formatDateTime } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { getThread } from "@/lib/support";
import { cn } from "@/lib/utils";

export const metadata = { title: "Conversation" };

export default async function SupportThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  const thread = await getThread(prisma, admin.id, id).catch(() => null);
  if (!thread) notFound();

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{thread.user.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {thread.user.email} · started {formatDateTime(thread.createdAt)} ·{" "}
            {thread.status === "OPEN" ? "Open conversation" : "Closed conversation"}
          </p>
        </div>
        <div className="flex gap-2">
          {thread.status === "OPEN" ? (
            <ActionForm action={setSupportStatusAction} submitLabel="Close conversation" variant="secondary" className="w-auto">
              <input type="hidden" name="threadId" value={thread.id} />
              <input type="hidden" name="status" value="CLOSED" />
            </ActionForm>
          ) : (
            <ActionForm action={setSupportStatusAction} submitLabel="Reopen conversation" variant="secondary" className="w-auto">
              <input type="hidden" name="threadId" value={thread.id} />
              <input type="hidden" name="status" value="OPEN" />
            </ActionForm>
          )}
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-card p-4" data-testid="support-thread">
        {thread.messages.map((message) => (
          <div
            key={message.id}
            className={cn(
              "max-w-[80%] rounded-xl px-3 py-2 text-sm",
              message.fromAdmin ? "ml-auto bg-primary text-primary-foreground" : "bg-muted",
            )}
            data-testid={`support-message-${message.fromAdmin ? "admin" : "user"}`}
          >
            <p className="whitespace-pre-wrap">{message.body}</p>
            <p className={cn("mt-1 text-[11px]", message.fromAdmin ? "text-primary-foreground/80" : "text-muted-foreground")}>
              {message.fromAdmin ? "You" : thread.user.name} · {formatDateTime(message.createdAt)}
            </p>
          </div>
        ))}
      </div>

      <ActionForm action={replySupportAction} submitLabel="Send reply" testId="support-reply">
        <input type="hidden" name="threadId" value={thread.id} />
        <TextareaField label="Reply" name="body" required maxLength={2000} placeholder="Write the reply the user will see…" />
      </ActionForm>
    </section>
  );
}