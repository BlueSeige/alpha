"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** Wraps a number that updates live. When it goes up the text flashes green, when it goes down red (about 700ms; off for reduced motion). */
export function Flash({ value, children, className }: { value: string | number | null | undefined; children: React.ReactNode; className?: string }) {
  const [previous, setPrevious] = useState(value);
  const [flash, setFlash] = useState<{ dir: "up" | "down"; n: number } | null>(null);
  if (value !== previous) {
    setPrevious(value);
    const from = Number(previous);
    const to = Number(value);
    if (previous != null && value != null && Number.isFinite(from) && Number.isFinite(to) && from !== to) {
      setFlash({ dir: to > from ? "up" : "down", n: (flash?.n ?? 0) + 1 });
    }
  }
  return (
    <span key={flash?.n ?? 0} className={cn(flash && (flash.dir === "up" ? "flash-up" : "flash-down"), className)}>
      {children}
    </span>
  );
}
