"use client";

import { Eye, EyeOff } from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";

/** The device's choice to hide money amounts. It is client-only and never sent to the server. */
export const HIDE_BALANCE_KEY = "ps_hide_balance";
const EVENT = "ps-hide-balance";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function read(): boolean {
  try {
    return window.localStorage.getItem(HIDE_BALANCE_KEY) === "1";
  } catch {
    return false;
  }
}

export function useHideBalance(): [boolean, () => void] {
  const hidden = useSyncExternalStore(subscribe, read, () => false);
  const toggle = () => {
    try {
      window.localStorage.setItem(HIDE_BALANCE_KEY, hidden ? "0" : "1");
    } catch {
      // Storage is unavailable (private mode): the toggle simply does nothing.
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [hidden, toggle];
}

/** The eye button. Every <HideableAmount> on the page follows it. */
export function BalanceVisibilityToggle() {
  const [hidden, toggle] = useHideBalance();
  return (
    <button type="button" onClick={toggle} aria-label={hidden ? "Show balance" : "Hide balance"} aria-pressed={hidden} data-testid="hide-balance" className="rounded-md p-1 text-muted-foreground hover:text-foreground">
      {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  );
}

/** Shows its content, or a mask while the eye toggle is on. */
export function HideableAmount({ children, className }: { children: ReactNode; className?: string }) {
  const [hidden] = useHideBalance();
  return <span className={className} data-hidden={hidden ? "true" : undefined}>{hidden ? "••••••" : children}</span>;
}
