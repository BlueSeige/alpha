"use client";

import { Bell, Diamond, LogOut, Settings, SquareMinus, SquarePlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { AccountLabel } from "@/components/shell/account-label";
import { UserAvatar } from "@/components/shell/user-avatar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { authClient } from "@/lib/auth-client";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { DISPLAY_CURRENCY, formatMoney } from "@/lib/money";
import type { AccountSummary } from "@/lib/summary";
import { fullName, planLabel, showVerifiedBadge, type ShellUser } from "@/lib/user-display";

const MENU: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/deposit", label: "Add funds", icon: SquarePlus },
  { href: "/withdraw", label: "Withdraw", icon: SquareMinus },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/notifications", label: "Notifications", icon: Bell },
];

export function ProfilePopover({ user, summary }: { user: ShellUser; summary: AccountSummary }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const verified = showVerifiedBadge(user.verificationStatus);
  const money = (value: number) => <HideableAmount>{formatMoney(value, DISPLAY_CURRENCY)}</HideableAmount>;

  async function logOut() {
    await authClient.signOut();
    setOpen(false);
    router.push("/login");
    router.refresh();
  }

  const rows: [string, ReactNode][] = [
    ["Total Deposits", money(summary.totalDeposits)],
    ["Total Withdrawals", money(summary.totalWithdrawals)],
    ["Total Profits", money(summary.totalProfits)],
    ["Total trades", String(summary.totalTrades)],
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Account menu" className="rounded-xl transition-opacity hover:opacity-80">
          <UserAvatar firstName={user.firstName} lastName={user.lastName} verified={verified} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(36rem,calc(100vw-2rem))] p-0">
        <div className="grid sm:grid-cols-[1fr_13rem]">
          <div className="space-y-5 p-5">
            <div className="flex items-center gap-3">
              <UserAvatar firstName={user.firstName} lastName={user.lastName} verified={verified} />
              <div>
                <p className="font-semibold">{fullName(user)}</p>
                <AccountLabel role={user.role} />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex flex-1 items-center rounded-lg border-l-2 border-primary bg-secondary px-4 py-3">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  {planLabel(user.plan)}
                  <Diamond className="size-3 fill-muted-foreground text-muted-foreground" />
                </span>
              </div>
              <Button asChild className="h-11 px-5 font-bold">
                <Link href="/services/subscribe" onClick={() => setOpen(false)}>
                  UPGRADE
                </Link>
              </Button>
            </div>
            <div>
              <h3 className="mb-3 text-sm font-semibold">Account Summary</h3>
              <dl className="space-y-2 text-sm">
                {rows.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
          <div className="flex flex-col gap-1 border-t border-border bg-secondary/40 p-3 sm:border-l sm:border-t-0">
            {MENU.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <Icon className="size-[18px]" />
                {label}
              </Link>
            ))}
            <button
              type="button"
              onClick={logOut}
              className="mt-4 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:mt-auto"
            >
              <LogOut className="size-[18px]" />
              Log out
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
