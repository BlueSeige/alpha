import { Globe } from "lucide-react";
import Link from "next/link";
import { AccountSwitcher } from "@/components/shell/account-switcher";
import { MobileNav } from "@/components/shell/mobile-nav";
import { NotificationsBell } from "@/components/shell/notifications-bell";
import { PageTitle } from "@/components/shell/page-title";
import { PrivacyToggle } from "@/components/shell/privacy-toggle";
import { ProfilePopover } from "@/components/shell/profile-popover";
import { Button } from "@/components/ui/button";
import type { AccountBalances } from "@/lib/balances";
import type { AccountMode } from "@/lib/mode";
import type { AccountSummary } from "@/lib/summary";
import type { ShellUser } from "@/lib/user-display";

type HeaderProps = {
  user: ShellUser;
  mode: AccountMode;
  balances: AccountBalances;
  summary: AccountSummary;
  unread: number;
};

export function Header({ user, mode, balances, summary, unread }: HeaderProps) {
  return (
    <header className="flex h-[72px] shrink-0 items-center justify-between gap-3 rounded-2xl bg-card px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <MobileNav user={user} />
        <PageTitle />
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-3">
        <Button asChild variant="ghost" size="icon" className="hidden size-11 sm:inline-flex">
          <Link href="/settings/account" aria-label="Language and account settings" title="Language and account settings">
            <Globe className="size-5" />
          </Link>
        </Button>
        <PrivacyToggle />
        <AccountSwitcher mode={mode} balances={balances} />
        <NotificationsBell count={unread} />
        <ProfilePopover user={user} summary={summary} />
      </div>
    </header>
  );
}
