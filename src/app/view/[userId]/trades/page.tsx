import Link from "next/link";
import { loadViewSubject } from "@/app/view/[userId]/load";
import { TradeView } from "@/components/pages/trade-view";
import { oneOf } from "@/lib/admin/form";
import { isSimulation } from "@/lib/simulation";
import { cn } from "@/lib/utils";

export default async function ViewTrades({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { subject } = await loadViewSubject((await params).userId);
  const mode = oneOf((await searchParams).mode, ["REAL", "DEMO"] as const) ?? "REAL";
  return (
    <div className="space-y-4">
      <nav aria-label="Account" className="flex gap-2">
        {(["REAL", "DEMO"] as const).map((m) => (
          <Link key={m} href={`/view/${subject.id}/trades?mode=${m}`} aria-current={m === mode ? "page" : undefined}
            className={cn("rounded-lg px-3 py-2 text-sm", m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground")}>
            {m === "REAL" ? "Real" : "Demo"}
          </Link>
        ))}
      </nav>
      <TradeView subject={{ userId: subject.id }} mode={mode} readOnly simulation={isSimulation()} />
    </div>
  );
}
