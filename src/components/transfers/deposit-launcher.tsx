"use client";

import { CreditCard } from "lucide-react";
import { useState } from "react";
import { DepositDialog } from "@/components/transfers/deposit-dialog";
import { Button } from "@/components/ui/button";
import type { DepositChoices } from "@/lib/transfers/queries";

export function DepositLauncher({ choices, disabledReason, simulation }: { choices: DepositChoices; disabledReason?: string; simulation: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={Boolean(disabledReason)} title={disabledReason} className="h-11 gap-2 px-4">
        <CreditCard className="size-4" /> Deposit now
      </Button>
      <DepositDialog open={open} onOpenChange={setOpen} choices={choices} simulation={simulation} />
    </>
  );
}
