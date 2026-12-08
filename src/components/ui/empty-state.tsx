import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** A link button under the text, for the obvious next step. */
  action?: { label: string; href: string };
  className?: string;
  "data-testid"?: string;
};

/** What a list shows when it has nothing to show: an icon, one line, and where to go next. */
export function EmptyState({ icon: Icon, title, description, action, className, "data-testid": testId }: Props) {
  return (
    <div data-testid={testId} className={cn("flex flex-col items-center gap-2 px-4 py-10 text-center", className)}>
      <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-muted-foreground">
        <Icon aria-hidden className="size-5" />
      </span>
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="max-w-xs text-xs text-muted-foreground">{description}</p>}
      {action && (
        <Button asChild variant="secondary" size="sm" className="mt-1">
          <Link href={action.href}>{action.label}</Link>
        </Button>
      )}
    </div>
  );
}
