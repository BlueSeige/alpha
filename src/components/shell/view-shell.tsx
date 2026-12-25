import { Eye } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { SimulationNotice } from "@/components/shell/simulation-notice";
import { ViewMobileNav } from "@/components/shell/view-mobile-nav";
import type { AccountBalances } from "@/lib/balances";
import { DISPLAY_CURRENCY, formatMoney } from "@/lib/money";

type Props = { userId: string; name: string; balances: AccountBalances; unread: number; children: React.ReactNode };

/** A static copy of the app shell for an admin looking at a user's account. Nothing in it is interactive beyond links. */
export function ViewShell({ userId, name, balances, unread, children }: Props) {
  const link = "rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground";
  return (
    <div className="flex h-screen flex-col gap-3 p-3">
      <div role="status" data-testid="view-banner" className="flex items-center justify-between rounded-xl bg-primary/15 px-4 py-2.5 text-sm">
        <span className="flex items-center gap-2">
          <Eye className="size-4" />
          Viewing as {name} (read-only)
        </span>
        <Link href={`/manage/users/${userId}`} className="font-medium text-primary underline underline-offset-4">Exit</Link>
      </div>
      <div className="flex min-h-0 flex-1 gap-3">
        <aside className="hidden w-[260px] shrink-0 flex-col gap-4 rounded-2xl bg-sidebar p-3 lg:flex">
          <div className="px-2 pt-2"><Logo /></div>
          <nav aria-label="Viewed account" className="flex flex-col gap-1">
            <Link className={link} href={`/view/${userId}/dashboard`}>Dashboard</Link>
            <Link className={link} href={`/view/${userId}/deposit`}>Deposit</Link>
            <Link className={link} href={`/view/${userId}/withdraw`}>Withdraw</Link>
            <Link className={link} href={`/view/${userId}/assets`}>Assets</Link>
            <Link className={link} href={`/view/${userId}/trades`}>Trades</Link>
            <Link className={link} href={`/view/${userId}/earn`}>Earn and services</Link>
            <Link className={link} href={`/view/${userId}/notifications`}>Notifications{unread > 0 ? ` (${unread})` : ""}</Link>
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <header className="flex h-[72px] shrink-0 items-center justify-between gap-3 rounded-2xl bg-card px-4 sm:px-6">
            <ViewMobileNav userId={userId} name={name} unread={unread} />
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <span className="rounded-xl bg-secondary px-3 py-2.5 text-sm font-semibold sm:px-4" data-testid="view-real">
                Real {formatMoney(balances.REAL, DISPLAY_CURRENCY)}
              </span>
              <span className="rounded-xl bg-secondary px-3 py-2.5 text-sm font-semibold sm:px-4" data-testid="view-demo">
                Demo {formatMoney(balances.DEMO, DISPLAY_CURRENCY)}
              </span>
            </div>
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto rounded-2xl bg-card p-4 sm:p-6">{children}</main>
          <SimulationNotice className="shrink-0 px-2 text-center" />
        </div>
      </div>
    </div>
  );
}
