import { Globe } from "lucide-react";
import { AccountSwitcher } from "@/components/shell/account-switcher";
import { MobileNav } from "@/components/shell/mobile-nav";
import { NotificationsBell } from "@/components/shell/notifications-bell";
import { PageTitle } from "@/components/shell/page-title";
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
};

export function Header({ user, mode, balances, summary }: HeaderProps) {
  return (
    <header className="flex h-[72px] shrink-0 items-center justify-between gap-3 rounded-2xl bg-card px-4 sm:px-6">
      <div className="flex items-center gap-2">
        <MobileNav user={user} />
        <PageTitle />
      </div>
      <div className="flex items-center gap-1 sm:gap-3">
        <Button variant="ghost" size="icon" disabled aria-label="Language (coming soon)" title="Language (coming soon)" className="size-11">
          <Globe className="size-5" />
        </Button>
        <AccountSwitcher mode={mode} balances={balances} currency={user.accountCurrency} />
        <NotificationsBell count={0} />
        <ProfilePopover user={user} summary={summary} />
      </div>
    </header>
  );
}
