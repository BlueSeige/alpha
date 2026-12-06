type ComingSoonProps = { title: string; description: string; phase: number };

export function ComingSoon({ title, description, phase }: ComingSoonProps) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center py-24 text-center">
      <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-medium tracking-wide text-muted-foreground">
        Coming in sub-project {phase}
      </span>
      <h1 className="mt-6 text-3xl font-semibold">{title}</h1>
      <p className="mt-3 text-muted-foreground">{description}</p>
    </div>
  );
}
