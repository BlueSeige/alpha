import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type StepItem = { title: string; state: "done" | "active" | "todo"; children?: React.ReactNode };

/** The numbered, connected steps of the reference dialogs. */
export function Stepper({ steps }: { steps: StepItem[] }) {
  return (
    <ol>
      {steps.map((step, index) => (
        <li key={step.title} className="relative flex gap-3 pb-5 last:pb-0" aria-current={step.state === "active" ? "step" : undefined}>
          {index < steps.length - 1 && (
            <span aria-hidden className={cn("absolute bottom-0 left-3 top-6 w-0.5 -translate-x-1/2", step.state === "done" ? "bg-primary" : "bg-border")} />
          )}
          <span
            className={cn(
              "relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
              step.state === "todo" ? "border-primary/60 bg-card text-primary" : "border-primary bg-primary text-primary-foreground",
            )}
          >
            {step.state === "done" ? <Check className="size-3.5" /> : index + 1}
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <p className={cn("text-sm font-semibold", step.state === "todo" && "text-muted-foreground")}>{step.title}</p>
            {step.children}
          </div>
        </li>
      ))}
    </ol>
  );
}
