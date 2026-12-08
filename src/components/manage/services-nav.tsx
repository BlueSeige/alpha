"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** The sub-navigation of the Services section. Later batches add their pages here. */
const LINKS = [
  { label: "Plans", href: "/manage/services/plans" },
  { label: "Signals", href: "/manage/services/signals" },
  { label: "Cards", href: "/manage/services/cards" },
];

export function ServicesNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Services sections" className="flex flex-wrap gap-2">
      {LINKS.map((link) => {
        const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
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
