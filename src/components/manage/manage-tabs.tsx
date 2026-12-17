"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type PendingCounts = { deposits: number; withdrawals: number; openTrades: number; kyc: number; cards: number; support: number };

export function ManageTabs({ counts, simulation }: { counts: PendingCounts; simulation: boolean }) {
  const pathname = usePathname();
  const tabs = [
    { label: "Users", href: "/manage/users", count: 0, id: "users" },
    { label: "Payments", href: "/manage/payments", count: counts.deposits, id: "payments" },
    { label: "Withdrawals", href: "/manage/withdrawals", count: counts.withdrawals, id: "withdrawals" },
    { label: "Trades", href: "/manage/trades", count: counts.openTrades, id: "trades" },
    { label: "Support", href: "/manage/support", count: counts.support, id: "support" },
    { label: "KYC", href: "/manage/kyc", count: counts.kyc, id: "kyc" },
    { label: "Services", href: "/manage/services", count: counts.cards, id: "services" },
    { label: "Earn", href: "/manage/earn", count: 0, id: "earn" },
    { label: "Wallets", href: "/manage/wallets", count: 0, id: "wallets" },
    { label: "Bank details", href: "/manage/bank-details", count: 0, id: "bank-details" },
    ...(simulation ? [{ label: "Prices", href: "/manage/prices", count: 0, id: "prices" }] : []),
    { label: "Analytics", href: "/manage/analytics", count: 0, id: "analytics" },
    { label: "Audit", href: "/manage/audit", count: 0, id: "audit" },
  ];
  return (
    <nav aria-label="Admin sections" className="flex flex-wrap gap-x-6 gap-y-2 border-b border-border">
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.count > 0 && (
              <span data-testid={`count-${tab.id}`} className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">{tab.count}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
