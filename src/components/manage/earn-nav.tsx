"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "Products", href: "/manage/earn", exact: true },
  { label: "Positions", href: "/manage/earn/positions", exact: false },
];

/** The sub-navigation of the Earn section. */
export function EarnAdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Earn sections" className="flex flex-wrap gap-2">
      {LINKS.map((link) => {
        const active = link.exact ? pathname === link.href : pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn("rounded-lg px-3 py-1.5 text-sm transition-colors", active ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground")}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
