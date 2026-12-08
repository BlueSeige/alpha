import { Logo } from "@/components/brand/logo";

type AuthCardProps = { title: string; subtitle?: string; children: React.ReactNode };

export function AuthCard({ title, subtitle, children }: AuthCardProps) {
  return (
    <div className="w-full max-w-md">
      <div className="mb-8 flex justify-center">
        <Logo size="lg" />
      </div>
      <div className="rounded-2xl border border-border bg-card p-8 shadow-xl">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-muted-foreground">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}
