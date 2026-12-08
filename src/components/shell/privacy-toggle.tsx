"use client";

import { Eye, EyeOff } from "lucide-react";
import { useHideBalance } from "@/components/dashboard/balance-visibility";
import { Button } from "@/components/ui/button";

/** The header eye: hides every money amount in the app until it is switched off again. */
export function PrivacyToggle() {
  const [hidden, toggle] = useHideBalance();
  const label = hidden ? "Show all amounts" : "Hide all amounts";
  return (
    <Button type="button" variant="ghost" size="icon" onClick={toggle} aria-label={label} title={label} aria-pressed={hidden} data-testid="privacy-toggle" className="size-10 sm:size-11">
      {hidden ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
    </Button>
  );
}
