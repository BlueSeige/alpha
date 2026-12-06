import { ChatSlot } from "@/components/shell/chat-slot";
import { Header } from "@/components/shell/header";
import { PopupHost, type Popup } from "@/components/shell/popup-host";
import { SidebarContent } from "@/components/shell/sidebar";
import type { AccountBalances } from "@/lib/balances";
import type { AccountMode } from "@/lib/mode";
import type { AccountSummary } from "@/lib/summary";
import type { ShellUser } from "@/lib/user-display";

type AppShellProps = {
  user: ShellUser;
  mode: AccountMode;
  balances: AccountBalances;
  summary: AccountSummary;
  unread: number;
  popup: Popup | null;
  children: React.ReactNode;
};

export function AppShell({ user, mode, balances, summary, unread, popup, children }: AppShellProps) {
  return (
    <div className="flex h-screen gap-3 p-3">
      <aside className="hidden w-[260px] shrink-0 rounded-2xl bg-sidebar p-3 lg:block">
        <SidebarContent user={user} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Header user={user} mode={mode} balances={balances} summary={summary} unread={unread} />
        <main className="min-h-0 flex-1 overflow-y-auto rounded-2xl bg-card p-4 sm:p-6">{children}</main>
      </div>
      <ChatSlot />
      <PopupHost popup={popup} />
    </div>
  );
}
