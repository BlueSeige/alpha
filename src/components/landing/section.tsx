import { cn } from "@/lib/utils";

/** Dashed-border eyebrow pill, big H2, muted paragraph: the header every section shares. */
export function SectionHeader({
  eyebrow,
  title,
  children,
  className,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto max-w-2xl text-center", className)}>
      <span
        className="lp-reveal inline-flex items-center rounded-full border border-dashed border-primary/50 bg-primary/5 px-3 py-1 text-xs font-medium text-primary"
        style={{ ["--i" as string]: 0 }}
      >
        {eyebrow}
      </span>
      <h2
        className="lp-reveal mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl lg:text-5xl"
        style={{ ["--i" as string]: 1 }}
      >
        {title}
      </h2>
      <p className="lp-reveal mt-4 text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg" style={{ ["--i" as string]: 2 }}>
        {children}
      </p>
    </div>
  );
}

export function Reveal({
  i = 0,
  className,
  children,
  as: Tag = "div",
}: {
  i?: number;
  className?: string;
  children: React.ReactNode;
  as?: "div" | "li" | "article";
}) {
  return (
    <Tag className={cn("lp-reveal", className)} style={{ ["--i" as string]: i }}>
      {children}
    </Tag>
  );
}
