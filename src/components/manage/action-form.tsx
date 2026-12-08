"use client";

import { AlertTriangle, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { SuccessPanel } from "@/components/ui/success-check";
import type { ActionResult } from "@/lib/admin/action";
import { confirmMessage, type ConfirmSpec } from "@/lib/admin/form";
import { toastResult, type ResultToast } from "@/lib/toast";
import { splitMessage } from "@/lib/toast-message";
import { cn } from "@/lib/utils";

/**
 * Text that may depend on what was submitted, for example "BTCUSD Buy, $100 at 25x". A function works inside client components; server
 * components pass a string, where {field} is replaced by that form field and {message} by the server's message.
 */
type Describe = string | ((data: FormData, message: string) => string | undefined);

export type ActionFormProps = {
  action: (formData: FormData) => Promise<ActionResult>;
  submitLabel: string;
  children?: ReactNode;
  confirm?: ConfirmSpec;
  variant?: "default" | "destructive" | "secondary";
  /** Extra classes for the submit button, for example the green Buy and red Sell buttons on the trade ticket. */
  submitClassName?: string;
  resetOnSuccess?: boolean;
  className?: string;
  testId?: string;
  disabled?: boolean;
  onSuccess?: (message: string) => void;
  /** Success and failure toast text. By default the first sentence of the server message is the title and the rest the description. */
  toast?: Omit<ResultToast, "description"> & { description?: Describe };
  /** For the big moments: also show an animated tick over the form for a moment after success. */
  celebrate?: { title: string; description?: Describe; ms?: number };
};

const resolve = (text: Describe | undefined, data: FormData, message: string) =>
  typeof text === "function"
    ? text(data, message)
    : text?.replace(/\{(\w+)\}/g, (_, key: string) => (key === "message" ? message : String(data.get(key) ?? "")));

export function ActionForm({
  action, submitLabel, children, confirm, variant = "default", submitClassName, resetOnSuccess = true, className, testId, disabled = false, onSuccess, toast, celebrate,
}: ActionFormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [done, setDone] = useState<{ title: string; description?: string } | null>(null);
  // One key per use, minted at submit time. A double submit or a retry reuses it, so the server applies the change once; a success renews it.
  const keyRef = useRef<string | null>(null);
  const doneMs = celebrate?.ms ?? 2200;

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), doneMs);
    return () => clearTimeout(timer);
  }, [done, doneMs]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    keyRef.current ??= crypto.randomUUID();
    data.set("idempotencyKey", keyRef.current);
    const message = confirmMessage(confirm, data);
    if (message && armed !== message) {
      setArmed(message);
      setFailure(null);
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
      if (outcome.ok) {
        setFailure(null);
        toastResult(outcome, { ...toast, description: resolve(toast?.description, data, outcome.message) });
        if (celebrate) {
          const split = splitMessage(outcome.message);
          setDone({ title: celebrate.title, description: resolve(celebrate.description, data, outcome.message) ?? split.description ?? split.title });
        }
        if (resetOnSuccess) form.reset();
        keyRef.current = null;
        router.refresh();
        onSuccess?.(outcome.message);
      } else {
        setFailure(outcome.error);
        toastResult(outcome, toast && { errorTitle: toast.errorTitle });
      }
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      onChange={() => armed && setArmed(null)}
      className={cn("relative space-y-4", done && "min-h-56", className)}
      data-testid={testId}
      aria-busy={pending}
    >
      {children}
      {armed && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-400" />
          <span>{armed} Press the button again to confirm.</span>
        </p>
      )}
      {failure && (
<FormError>{failure}</FormError>
      )}
      <Button type="submit" size="lg" variant={variant} className={cn("h-11 w-full transition-colors duration-150", submitClassName)} disabled={pending || disabled}>
        {pending && <Loader2 aria-hidden className="animate-spin" />}
        {pending ? "Working…" : armed ? "Confirm" : submitLabel}
      </Button>
      {done && (
        <div onClick={() => setDone(null)} className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-card/[0.97] backdrop-blur-sm">
          <SuccessPanel title={done.title} description={done.description} />
        </div>
      )}
    </form>
  );
}
