"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

type Props = { userId: string; name: string; unread: number };

const link = "rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground";

/** The hamburger drawer of the admin view shell, shown where the sidebar is hidden on small screens. */
export function ViewMobileNav({ userId, name, unread }: Props) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <div className="lg:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Open menu">
            <Menu className="size-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" aria-describedby={undefined} className="w-[280px] bg-sidebar p-4">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <div className="flex h-full min-h-0 flex-col gap-4">
            <div className="px-2 pt-2 text-sm font-medium" data-testid="view-mobile-title">Viewing as {name} (read-only)</div>
            <nav aria-label="Viewed account" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
              <Link className={link} href={`/view/${userId}/dashboard`} onClick={close}>Dashboard</Link>
              <Link className={link} href={`/view/${userId}/deposit`} onClick={close}>Deposit</Link>
              <Link className={link} href={`/view/${userId}/withdraw`} onClick={close}>Withdraw</Link>
              <Link className={link} href={`/view/${userId}/assets`} onClick={close}>Assets</Link>
              <Link className={link} href={`/view/${userId}/trades`} onClick={close}>Trades</Link>
              <Link className={link} href={`/view/${userId}/earn`} onClick={close}>Earn and services</Link>
              <Link className={link} href={`/view/${userId}/notifications`} onClick={close}>Notifications{unread > 0 ? ` (${unread})` : ""}</Link>
            </nav>
            <Link className={link} href={`/manage/users/${userId}`} onClick={close}>Exit</Link>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}