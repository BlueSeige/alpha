"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { buildNav, isActivePath, type NavGroup, type NavLink } from "@/config/nav";
import type { Role } from "@/lib/roles";
import { cn } from "@/lib/utils";

type ItemProps = { link: NavLink; pathname: string; onNavigate?: () => void; nested?: boolean };

function NavItem({ link, pathname, onNavigate, nested }: ItemProps) {
  const active = isActivePath(pathname, link.href);
  const Icon = link.icon;
  return (
    <Link
      href={link.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
        nested && "pl-5",
        active
          ? "bg-sidebar-accent text-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
      )}
    >
      <Icon className="size-[18px] shrink-0" />
      <span>{link.label}</span>
    </Link>
  );
}

function NavSection({ group, pathname, onNavigate }: { group: NavGroup; pathname: string; onNavigate?: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
        <span>{group.label}</span>
        <ChevronDown className={cn("size-4 transition-transform", !open && "-rotate-90")} />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-1">
        {group.items.map((item) => (
          <NavItem key={item.href} link={item} pathname={pathname} onNavigate={onNavigate} nested />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function SidebarNav({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {buildNav(role).map((entry) =>
        entry.kind === "link" ? (
          <NavItem key={entry.href} link={entry} pathname={pathname} onNavigate={onNavigate} />
        ) : (
          <NavSection key={entry.id} group={entry} pathname={pathname} onNavigate={onNavigate} />
        ),
      )}
    </nav>
  );
}
