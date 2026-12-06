import { Logo } from "@/components/brand/logo";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import { UserCard } from "@/components/shell/user-card";
import type { ShellUser } from "@/lib/user-display";

/** Used by the desktop sidebar (server) and the mobile drawer (client), so it carries no "use client". */
export function SidebarContent({ user, onNavigate }: { user: ShellUser; onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col gap-4">
      <div className="px-2 pt-2">
        <Logo markClassName="size-9" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SidebarNav role={user.role} onNavigate={onNavigate} />
      </div>
      <UserCard user={user} />
    </div>
  );
}
