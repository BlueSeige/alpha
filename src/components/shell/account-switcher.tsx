"use client";

import { ChevronDown, Clock, CreditCard, type LucideIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { setAccountMode } from "@/actions/mode";
import { HideableAmount } from "@/components/dashboard/balance-visibility";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AccountBalances } from "@/lib/balances";
import { DISPLAY_CURRENCY, formatMoney } from "@/lib/money";
import type { AccountMode } from "@/lib/mode";
import { cn } from "@/lib/utils";

const OPTIONS: { mode: AccountMode; label: string; icon: LucideIcon }[] = [
  { mode: "REAL", label: "Real account", icon: CreditCard },
  { mode: "DEMO", label: "Demo account", icon: Clock },
];

type AccountSwitcherProps = { mode: AccountMode; balances: AccountBalances };

export function AccountSwitcher({ mode, balances }: AccountSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function choose(next: AccountMode) {
    startTransition(async () => {
      await setAccountMode(next);
      setOpen(false);
    });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="account-switcher"
          className="flex h-11 items-center gap-1.5 rounded-xl bg-secondary px-3 text-sm sm:gap-2 sm:px-4 font-semibold transition-colors hover:bg-secondary/80"
        >
          <HideableAmount>{formatMoney(balances[mode], DISPLAY_CURRENCY)}</HideableAmount>
          <span data-testid="active-mode" className="text-primary">
            {mode}
          </span>
          <ChevronDown className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-2 p-2">
        {OPTIONS.map(({ mode: optionMode, label, icon: Icon }) => (
          <button
            key={optionMode}
            type="button"
            data-testid={`mode-${optionMode}`}
            aria-pressed={mode === optionMode}
            disabled={pending}
            onClick={() => choose(optionMode)}
            className="flex w-full items-center justify-between rounded-xl bg-secondary p-4 text-left transition-colors hover:bg-secondary/70 disabled:opacity-60"
          >
            <span>
              <span className="block text-sm font-medium text-primary">{label}</span>
              <span className="mt-1 block text-lg font-bold"><HideableAmount>{formatMoney(balances[optionMode], DISPLAY_CURRENCY)}</HideableAmount></span>
            </span>
            <span
              className={cn(
                "grid size-12 place-items-center rounded-xl",
                mode === optionMode ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground",
              )}
            >
              <Icon className="size-5" />
            </span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
