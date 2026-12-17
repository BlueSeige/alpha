"use client";

import { MessageCircle, Send, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { chatAllowed, hasThirdPartyChat } from "@/components/shell/chat-slot";
import { formatDateTime } from "@/lib/admin/format";
import { cn } from "@/lib/utils";

type Message = { id: string; fromAdmin: boolean; body: string; createdAt: string };
type Thread = { id: string; status: "OPEN" | "CLOSED"; messages: Message[] };

/**
 * The platform's own customer support chat, floating at the corner of every user page. Polls /api/support while the panel is
 * open so an admin reply shows up without a reload. Hidden on the console and view-as pages.
 */
export function SupportChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"home" | "chat">("home");
  const [threads, setThreads] = useState<Thread[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !chatAllowed(pathname)) return;
    let stopped = false;
    const load = async () => {
      try {
        const response = await fetch("/api/support", { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as { threads: Thread[] };
        if (!stopped) setThreads(payload.threads);
      } catch {
        // a failed poll just means the next one tries again
      }
    };
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [open, pathname]);

  const thread = threads[0];
  const closed = thread !== undefined && thread.status === "CLOSED";

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [thread?.messages.length, open]);

  if (!chatAllowed(pathname) || hasThirdPartyChat()) return null;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "Could not send your message.");
        return;
      }
      setDraft("");
      const fresh = await fetch("/api/support", { cache: "no-store" });
      if (fresh.ok) setThreads(((await fresh.json()) as { threads: Thread[] }).threads);
    } catch {
      setError("Could not reach the support chat. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {open && (
        <div className="fixed bottom-20 right-4 z-50 flex h-[30rem] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl sm:bottom-24 sm:right-6">
          <div className="bg-primary px-5 py-4 text-primary-foreground">
            <p className="text-2xl font-semibold">Hi there!</p>
            <p className="mt-1 text-sm opacity-90">We typically reply within a few minutes</p>
          </div>
          {tab === "home" ? (
            <div className="flex flex-1 flex-col justify-center gap-4 bg-secondary/40 p-6">
              <button type="button" onClick={() => setTab("chat")} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left shadow-sm hover:bg-secondary">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-primary"><MessageCircle aria-hidden /></span>
                <span>
                  <span className="block text-sm font-medium">Chat with us now</span>
                  <span className="block text-xs text-muted-foreground">Will reply in a few minutes</span>
                </span>
              </button>
              <p className="text-xs text-muted-foreground">
                Ask about deposits, withdrawals, trades or anything else. Every message is answered by the platform team.
              </p>
            </div>
          ) : (
            <>
              <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-4">
                {thread === undefined && (
                  <p className="text-sm text-muted-foreground">
                    No messages yet. Say hello and our team will get back to you shortly.
                  </p>
                )}
                {thread?.messages.map((message) => (
                  <div key={message.id} className={cn("max-w-[85%] rounded-xl px-3 py-2 text-sm", message.fromAdmin ? "bg-muted" : "ml-auto bg-primary text-primary-foreground")}>
                    <p className="whitespace-pre-wrap">{message.body}</p>
                    <p className={cn("mt-1 text-[11px]", message.fromAdmin ? "text-muted-foreground" : "text-primary-foreground/80")}>
                      {message.fromAdmin ? "Support" : "You"} · {formatDateTime(new Date(message.createdAt))}
                    </p>
                  </div>
                ))}
                {closed && (
                  <p className="rounded-lg border border-border p-3 text-xs text-muted-foreground">
                    This conversation is closed. Send a new message to start a fresh one.
                  </p>
                )}
                {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
              </div>
              <form onSubmit={send} className="flex items-center gap-2 border-t border-border p-3">
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Write a message…"
                  maxLength={2000}
                  aria-label="Message"
                  className="h-10 flex-1 rounded-lg border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
                <Button type="submit" size="icon" aria-label="Send message" disabled={sending || !draft.trim()}>
                  <Send aria-hidden />
                </Button>
              </form>
            </>
          )}
          <nav aria-label="Chat tabs" className="grid grid-cols-2 border-t border-border text-sm">
            <button type="button" onClick={() => setTab("home")} className={cn("flex items-center justify-center gap-2 py-3 font-medium", tab === "home" ? "text-primary" : "text-muted-foreground hover:text-foreground")}>
              <MessageCircle aria-hidden className="size-4" /> Home
            </button>
            <button type="button" onClick={() => setTab("chat")} className={cn("flex items-center justify-center gap-2 py-3 font-medium", tab === "chat" ? "text-primary" : "text-muted-foreground hover:text-foreground")}>
              <Send aria-hidden className="size-4" /> Conversation
            </button>
          </nav>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Close the support chat" : "Open the support chat"}
        className="fixed bottom-4 right-4 z-50 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-primary/90 sm:bottom-6 sm:right-6"
      >
        {open ? <X aria-hidden className="size-6" /> : <MessageCircle aria-hidden className="size-6" />}
      </button>
    </>
  );
}