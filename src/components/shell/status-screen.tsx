import { Compass, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type Props = {
  tone: "notFound" | "error";
  title: string;
  description: string;
  /** Present on error screens: tries the page again. */
  onRetry?: () => void;
  homeHref?: string;
  homeLabel?: string;
};

const ICON: Record<Props["tone"], LucideIcon> = { notFound: Compass, error: TriangleAlert };

/** A friendly full-width message for 404 and error screens: icon, short text, and a way out. */
export function StatusScreen({ tone, title, description, onRetry, homeHref = "/dashboard", homeLabel = "Go to dashboard" }: Props) {
  const Icon = ICON[tone];
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-20 text-center" data-testid={tone === "error" ? "error-screen" : "not-found-screen"}>
      <span className={`flex size-14 items-center justify-center rounded-full ${tone === "error" ? "bg-red-500/10 text-red-400" : "bg-primary/10 text-primary"}`}>
        <Icon aria-hidden className="size-6" />
      </span>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-sm text-muted-foreground">{description}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {onRetry && <Button onClick={onRetry}>Try again</Button>}
        <Button asChild variant={onRetry ? "secondary" : "default"}>
          <Link href={homeHref}>{homeLabel}</Link>
        </Button>
      </div>
    </div>
  );
}
