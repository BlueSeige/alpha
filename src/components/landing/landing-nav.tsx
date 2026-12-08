"use client";

import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { LANDING_LINKS } from "@/components/landing/links";

const pill =
  "inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full border border-border bg-secondary px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted active:translate-y-px";
const solid =
  "lp-cta h-9 items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-semibold text-primary-foreground";

export function LandingNav() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" aria-label="Primestone Capitals home" className="shrink-0">
          <Logo markClassName="size-8" className="gap-2.5 [&_span.block:first-child]:text-[17px]" />
        </Link>

        <nav aria-label="Sections" className="hidden items-center gap-1 md:flex">
          {LANDING_LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="rounded-full px-3.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              {l.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link href="/login" className={pill}>
            Log in
          </Link>
          <Link href="/register" className={`${solid} hidden sm:inline-flex`}>
            Sign up
          </Link>
          <button
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="landing-mobile-menu"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-secondary text-foreground transition-colors hover:bg-muted active:translate-y-px md:hidden"
          >
            {open ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>

      {open && (
        <div id="landing-mobile-menu" className="border-t border-border/60 bg-background/95 md:hidden">
          <nav aria-label="Sections" className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-3">
            {LANDING_LINKS.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-3 text-base text-foreground transition-colors hover:bg-secondary"
              >
                {l.label}
              </a>
            ))}
            <Link href="/register" onClick={() => setOpen(false)} className={`${solid} mt-2 inline-flex h-11 text-base`}>
              Sign up
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}
