"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { copyStatus, copyText, type CopyAttempt } from "@/lib/transfers/copy-gate";

/**
 * Copies on click and always reports it, even when the browser blocks the clipboard (the user is then asked to copy by hand).
 * The outcome is tied to the value that was copied, so a new value (another token or network) never shows the previous check.
 */
function useCopy(value: string, onCopied: () => void) {
  const [attempt, setAttempt] = useState<CopyAttempt>(null);
  const copy = async () => {
    const ok = await copyText(value);
    setAttempt({ value, ok });
    onCopied();
  };
  return { state: copyStatus(attempt, value), copy };
}

const FAILED = "Could not copy automatically, select the text and copy it";

export function CopyField({ label, value, onCopied }: { label: string; value: string; onCopied: () => void }) {
  const { state, copy } = useCopy(value, onCopied);
  return (
    <div>
      <div className="flex items-center gap-2 rounded-xl bg-secondary/60 p-3">
        <p className="min-w-0 flex-1 break-all font-mono text-sm" data-testid="copy-value">{value}</p>
        <Button type="button" variant="secondary" size="icon" aria-label={`Copy ${label}`} onClick={copy}>
          {state === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
        </Button>
      </div>
      {state === "failed" && <p role="status" className="mt-1 text-xs text-muted-foreground">{FAILED}</p>}
    </div>
  );
}

export function CopyRow({ label, value, onCopied }: { label: string; value: string; onCopied: () => void }) {
  const { state, copy } = useCopy(value, onCopied);
  return (
    <div>
      <div className="flex items-center gap-3 py-1.5 text-sm">
        <span className="w-36 shrink-0 text-muted-foreground">{label}:</span>
        <span className="min-w-0 flex-1 break-all text-right font-semibold">{value}</span>
        <button type="button" onClick={copy} aria-label={`Copy ${label}`} className="shrink-0 rounded-md p-1 text-primary hover:bg-secondary">
          {state === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
        </button>
      </div>
      {state === "failed" && <p role="status" className="text-xs text-muted-foreground">{FAILED}</p>}
    </div>
  );
}
