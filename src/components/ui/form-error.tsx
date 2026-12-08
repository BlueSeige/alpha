import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = { children: React.ReactNode; id?: string; className?: string; "data-testid"?: string };

/** A field-level validation message: red text with an icon, shown right under the field. */
export function FieldError({ children, id, className, "data-testid": testId }: Props) {
  return (
    <p id={id} role="alert" data-testid={testId} className={cn("flex items-start gap-1.5 text-sm text-destructive", className)}>
      <AlertCircle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** A form-level failure: a red panel with an icon. Pair it with an error toast. */
export function FormError({ children, id, className, "data-testid": testId }: Props) {
  return (
    <p id={id} role="alert" data-testid={testId} className={cn("flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200", className)}>
      <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-red-400" />
      <span>{children}</span>
    </p>
  );
}
