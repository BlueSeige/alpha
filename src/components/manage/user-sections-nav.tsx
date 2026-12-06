"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { label: "Profile", path: "" },
  { label: "Security", path: "/security" },
  { label: "Actions", path: "/actions" },
  { label: "Balances", path: "/balances" },
  { label: "Wallets", path: "/wallets" },
];

export function UserSectionsNav({ id }: { id: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="User sections" className="flex gap-1 overflow-x-auto md:w-44 md:shrink-0 md:flex-col">
      {SECTIONS.map((s) => {
        const href = `/manage/users/${id}${s.path}`;
        const active = pathname === href;
        return (
          <Link
            key={s.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              active ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
            )}
          >
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}
