"use client";

import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { WithdrawDialog } from "@/components/transfers/withdraw-dialog";
import { Button } from "@/components/ui/button";
import type { WithdrawAsset } from "@/lib/transfers/queries";

export function WithdrawLauncher({ assets, disabledReason, simulation }: { assets: WithdrawAsset[]; disabledReason?: string; simulation: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={Boolean(disabledReason)} title={disabledReason} className="h-11 gap-2 px-4">
        <ArrowUpRight className="size-4" /> Withdraw now
      </Button>
      <WithdrawDialog open={open} onOpenChange={setOpen} assets={assets} simulation={simulation} />
    </>
  );
}
