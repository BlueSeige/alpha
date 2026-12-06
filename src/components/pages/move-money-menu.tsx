"use client";

import { ArrowUpRight, ChevronDown, Plus, TrendingUp, Zap } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function MoveMoneyMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="h-11 gap-2 px-4 text-primary">
          <Zap className="size-4" /> Move money <ChevronDown className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem asChild><Link href="/deposit"><Plus /> Deposit</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/withdraw"><ArrowUpRight /> Withdraw</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/trade"><TrendingUp /> Trade</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
