"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/admin/action";
import { confirmMessage, type ConfirmSpec } from "@/lib/admin/form";
import { cn } from "@/lib/utils";

export type ActionFormProps = {
  action: (formData: FormData) => Promise<ActionResult>;
  submitLabel: string;
  children?: ReactNode;
  confirm?: ConfirmSpec;
  variant?: "default" | "destructive" | "secondary";
  resetOnSuccess?: boolean;
  className?: string;
  testId?: string;
  disabled?: boolean;
  onSuccess?: (message: string) => void;
};

export function ActionForm({ action, submitLabel, children, confirm, variant = "default", resetOnSuccess = true, className, testId, disabled = false, onSuccess }: ActionFormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  // One key per use, minted at submit time. A double submit or a retry reuses it, so the server applies the change once; a success renews it.
  const keyRef = useRef<string | null>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    keyRef.current ??= crypto.randomUUID();
    data.set("idempotencyKey", keyRef.current);
    const message = confirmMessage(confirm, data);
    if (message && armed !== message) {
      setArmed(message);
      setResult(null);
      return;
    }
    setArmed(null);
    startTransition(async () => {
      let outcome: ActionResult;
      try {
        outcome = await action(data);
      } catch (error) {
        // A network failure or a request the server refused before the action ran (such as a 413). The key is kept so a retry stays idempotent.
        console.error("Action failed", error);
        outcome = { ok: false, error: "Could not send the request. Check your connection and the file size, then try again." };
      }
      setResult(outcome);
      if (outcome.ok) {
        if (resetOnSuccess) form.reset();
        keyRef.current = null;
        router.refresh();
        onSuccess?.(outcome.message);
      }
    });
  }

  return (
    <form onSubmit={onSubmit} onChange={() => armed && setArmed(null)} className={cn("space-y-4", className)} data-testid={testId}>
      {children}
      {armed && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          {armed} Press the button again to confirm.
        </p>
      )}
      {result &&
        (result.ok ? (
          <p role="status" className="text-sm text-emerald-400">{result.message}</p>
        ) : (
          <p role="alert" className="text-sm text-destructive">{result.error}</p>
        ))}
      <Button type="submit" size="lg" variant={variant} className="h-11 w-full" disabled={pending || disabled}>
        {pending ? "Working…" : armed ? "Confirm" : submitLabel}
      </Button>
    </form>
  );
}
