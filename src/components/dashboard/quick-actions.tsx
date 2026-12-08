import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, TrendingUp, type LucideIcon } from "lucide-react";
import Link from "next/link";

const ACTIONS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/deposit", label: "Deposit", icon: ArrowDownToLine },
  { href: "/withdraw", label: "Withdraw", icon: ArrowUpFromLine },
  { href: "/trade", label: "Trade", icon: TrendingUp },
  { href: "/trade?side=convert", label: "Convert", icon: ArrowLeftRight },
];

/** Round shortcuts under the balance, for a phone where the Move money menu is a small target. */
export function QuickActions() {
  return (
    <nav aria-label="Quick actions" className="grid grid-cols-4 gap-2 sm:hidden" data-testid="quick-actions">
      {ACTIONS.map(({ href, label, icon: Icon }) => (
        <Link key={label} href={href} className="group flex flex-col items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
          <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-primary transition-all group-hover:bg-primary/15 group-active:scale-95">
            <Icon aria-hidden className="size-5" />
          </span>
          {label}
        </Link>
      ))}
    </nav>
  );
}
