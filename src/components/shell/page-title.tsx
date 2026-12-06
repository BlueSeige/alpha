"use client";

import { usePathname } from "next/navigation";
import { findNavLink, titleForPath } from "@/config/nav";

export function PageTitle() {
  const pathname = usePathname();
  const Icon = findNavLink(pathname)?.icon;
  return (
    <h2 className="flex items-center gap-2 text-base font-semibold">
      {Icon && <Icon className="size-[18px] text-muted-foreground" />}
      <span>{titleForPath(pathname)}</span>
    </h2>
  );
}
