import Link from "next/link";
import { cn } from "@/lib/utils";

export type EarnTab = { id: string; label: string };

/** Tab links driven by `?tab=`. The first tab is the page without a query. */
export function EarnTabs({ base, tabs, active, label }: { base: string; tabs: readonly EarnTab[]; active: string; label: string }) {
  return (
    <nav aria-label={label} className="flex gap-6 border-b border-border">
      {tabs.map((tab, index) => (
        <Link
          key={tab.id}
          href={index === 0 ? base : `${base}?tab=${tab.id}`}
          aria-current={tab.id === active ? "page" : undefined}
          className={cn("-mb-px border-b-2 pb-3 text-sm font-medium", tab.id === active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
