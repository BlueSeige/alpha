"use client";

import { usePathname } from "next/navigation";
import { findNavLink, titleForPath } from "@/config/nav";

export function PageTitle() {
  const pathname = usePathname();
  const Icon = findNavLink(pathname)?.icon;
  return (
    <h2 className="hidden min-w-0 items-center gap-2 sm:flex text-base font-semibold">
      {Icon && <Icon className="hidden size-[18px] shrink-0 text-muted-foreground sm:block" />}
      <span className="truncate">{titleForPath(pathname)}</span>
    </h2>
  );
}
